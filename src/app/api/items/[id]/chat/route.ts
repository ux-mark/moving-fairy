import { NextRequest } from 'next/server'
import type Anthropic from '@anthropic-ai/sdk'
import { getAuthenticatedProfile } from '@/lib/auth'
import {
  getOrCreateItemConversation,
  getConversationMessages,
  appendConversationMessage,
  getItemAssessment,
  updateItemAssessment,
  getSettings,
  addCategory,
} from '@/mcp'
import { composePerItemChatPrompt } from '@/lib/per-item-chat-prompt'
import { isCliMode, runCliAgentLoop, tidyReply } from '@/lib/claude-cli'
import { refreshAnthropicApiKey } from '@/lib/dev-api-key'
import {
  createAnthropicClient,
  getAislingCliModel,
  getApiKey,
  isRetryable401,
} from '@/lib/ai/executor'
import {
  buildImageAttachment,
  type ImageAttachment,
} from '@/lib/ai/image-attachment'
import { CHAT_TOOLS, mapChatItemUpdate } from '@/lib/ai/tools'
import { withModelFallback } from '@/lib/ai/models'

// ─── Route handler ────────────────────────────────────────────────────────────

// POST /api/items/:id/chat
// Sends a user message and streams Aisling's response via Server-Sent Events.
// Conversation history is persisted per-item. Assessment updates are persisted
// when Aisling calls the update_item_assessment tool.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, profile: maybeProfile } = await getAuthenticatedProfile()
  if (!user || !maybeProfile) {
    return Response.json({ error: 'Not authenticated' }, { status: 401 })
  }
  // Narrowed to non-null after the guard above
  const profile = maybeProfile

  // Reject early if no API key is configured (SDK path only — CLI mode injects its own key)
  if (!isCliMode()) {
    const apiKey = getApiKey(profile)
    if (!apiKey) {
      return Response.json(
        { error: 'No API key configured. Add your Anthropic API key in Settings.' },
        { status: 503 }
      )
    }
  }

  const { id: itemId } = await params
  const body = await req.json()
  const userMessage = body.message as string

  if (!userMessage?.trim()) {
    return Response.json({ error: 'Message is required' }, { status: 400 })
  }

  if (userMessage.length > 4000) {
    return Response.json(
      { error: 'Message is too long. Please keep messages under 4,000 characters.' },
      { status: 400 }
    )
  }

  // Fetch item and verify ownership
  const item = await getItemAssessment(itemId, profile.id)
  if (!item) {
    return Response.json({ error: 'Item not found' }, { status: 404 })
  }

  // Get or create conversation, save user message, load history
  const conversation = await getOrCreateItemConversation(itemId, profile.id)
  await appendConversationMessage(conversation.id, 'user', userMessage)
  const messages = await getConversationMessages(conversation.id)

  // Compose system prompt
  const systemPrompt = await composePerItemChatPrompt(profile, item)

  // Build messages array for LLM (role + content pairs), trimmed to last 20 to cap context.
  // System-role messages are display-only notes (e.g. "You changed the verdict to Sell.") —
  // filter them out before sending to the Anthropic API which only accepts 'user'/'assistant'.
  const MAX_CONTEXT_MESSAGES = 20
  const allLlmMessages = messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
  let llmMessages =
    allLlmMessages.length > MAX_CONTEXT_MESSAGES
      ? allLlmMessages.slice(-MAX_CONTEXT_MESSAGES)
      : allLlmMessages

  const cliModel = getAislingCliModel()

  // Read abort signal so we can cancel in-flight work if the client disconnects
  const { signal } = req

  // ─── Image attachment ──────────────────────────────────────────────────────
  // If the item has a photo, make it available to Aisling in this conversation.
  // SDK: attach as a base64 image block on the first user message.
  // CLI: download to /tmp so Aisling can use the Read tool to view it.
  let imageAttachment: ImageAttachment | null = null
  if (item.image_url) {
    try {
      imageAttachment = await buildImageAttachment(
        item.image_url,
        isCliMode(),
        `/tmp/chat-${itemId}.webp`
      )
    } catch (err) {
      console.warn('[per-item-chat] Could not attach image to chat:', err)
    }
  }

  // For CLI mode, put the Read instruction on the LATEST user message. Each
  // CLI run starts with nothing in view, so the photo has to be read on every
  // turn; an instruction buried on the first message of a long chat was being
  // skipped, and Aisling answered from the saved description instead.
  if (imageAttachment?.kind === 'cli' && llmMessages.length > 0) {
    const lastUserIdx = llmMessages.map((m) => m.role).lastIndexOf('user')
    if (lastUserIdx >= 0) {
      const original = llmMessages[lastUserIdx]
      llmMessages = [
        ...llmMessages.slice(0, lastUserIdx),
        {
          role: 'user',
          content:
            `[The photo of this item is at ${imageAttachment.tmpPath}. ` +
            `Use the Read tool to look at it before you reply.]\n\n` +
            (original?.content ?? ''),
        },
        ...llmMessages.slice(lastUserIdx + 1),
      ]
    }
  }

  // ─── Tool executor ─────────────────────────────────────────────────────────

  async function executeTool(
    name: string,
    input: Record<string, unknown>
  ): Promise<string> {
    if (name === 'render_assessment_card') {
      // Card rendering is handled client-side via the 'card' SSE event
      return JSON.stringify({ ok: true, rendered: true })
    }

    if (name === 'update_item_assessment') {
      try {
        const { changes, rejected } = mapChatItemUpdate(input)
        const saved = Object.keys(changes)

        // Nothing usable: say so plainly, so Aisling cannot tell the owner
        // a change was made when it was not.
        if (saved.length === 0) {
          return JSON.stringify({
            ok: false,
            saved: [],
            rejected,
            error: 'Nothing was saved. Tell the owner it was not saved, and why.',
          })
        }

        await updateItemAssessment(
          itemId,
          {
            ...changes,
            ...(changes.confidence !== undefined ? { needs_clarification: changes.confidence < 60 } : {}),
          },
          profile.id
        )

        if (changes.category) {
          try {
            const settings = await getSettings(profile.id)
            const existing = settings.categories ?? []
            if (!existing.some((c) => c.toLowerCase() === changes.category!.toLowerCase())) {
              await addCategory(profile.id, changes.category)
            }
          } catch (mergeErr) {
            console.warn('[per-item-chat] Could not merge category into seller settings:', mergeErr)
          }
        }

        return JSON.stringify({
          ok: true,
          saved: changes,
          ...(Object.keys(rejected).length > 0 ? { not_saved: rejected } : {}),
        })
      } catch (err) {
        return JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to update',
        })
      }
    }

    return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` })
  }

  // ─── Streaming response ────────────────────────────────────────────────────

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      let fullAssistantText = ''

      try {
        if (isCliMode()) {
          // CLI path — runCliAgentLoop handles the multi-turn tool-use loop
          console.log(`[per-item-chat] CLI mode: system prompt length=${systemPrompt.length}, messages=${llmMessages.length}, model=${cliModel}`)
          fullAssistantText = await runCliAgentLoop(
            systemPrompt,
            llmMessages,
            CHAT_TOOLS,
            cliModel,
            controller,
            executeTool,
            undefined,
            imageAttachment?.kind === 'cli' ? ['/tmp'] : undefined
          )
          console.log(`[per-item-chat] CLI response length=${fullAssistantText.length}`)
        } else {
          // SDK path — multi-turn tool-use loop
          const client = await createAnthropicClient(getApiKey(profile))

          const sdkTools = CHAT_TOOLS.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.input_schema,
          }))

          let currentMessages: Anthropic.MessageParam[] = llmMessages.map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: m.content,
          }))

          // Attach the item's photo to the first user message in the conversation
          // so Aisling can see it directly (no more "I can't pull it up" replies).
          if (imageAttachment?.kind === 'sdk') {
            const firstUserIdx = currentMessages.findIndex((m) => m.role === 'user')
            if (firstUserIdx >= 0) {
              const original = currentMessages[firstUserIdx]
              const originalText =
                typeof original?.content === 'string' ? original.content : ''
              currentMessages = [
                ...currentMessages.slice(0, firstUserIdx),
                {
                  role: 'user',
                  content: [
                    imageAttachment.block,
                    { type: 'text', text: originalText },
                  ],
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                } as any,
                ...currentMessages.slice(firstUserIdx + 1),
              ]
            }
          }

          for (let round = 0; round < 10; round++) {
            // Check abort before each LLM call
            if (signal.aborted) break

            let response: Anthropic.Message
            try {
              response = await withModelFallback('aisling', client, (model) => client.messages.create(
                {
                  model,
                  max_tokens: 8192,
                  system: systemPrompt,
                  // Tool input_schema uses a generic JSON Schema object that the SDK
                  // types more narrowly — the cast is unavoidable here.
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  tools: sdkTools as any,
                  messages: currentMessages,
                },
                { signal }
              ))
            } catch (err) {
              // Retry once on 401 in development (refreshes keychain token)
              if (isRetryable401(err)) {
                const retryClient = await createAnthropicClient(refreshAnthropicApiKey())
                response = await withModelFallback('aisling', retryClient, (model) => retryClient.messages.create(
                  {
                    model,
                    max_tokens: 8192,
                    system: systemPrompt,
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    tools: sdkTools as any,
                    messages: currentMessages,
                  },
                  { signal }
                ))
              } else {
                throw err
              }
            }

            let hasToolUse = false
            const toolResults: Anthropic.ToolResultBlockParam[] = []

            for (const block of response.content) {
              if (block.type === 'text') {
                const text =
                  fullAssistantText.trim() && !/\s$/.test(fullAssistantText)
                    ? '\n\n' + block.text
                    : block.text
                fullAssistantText += text
                controller.enqueue(
                  encoder.encode(`data: ${JSON.stringify(text)}\n\n`)
                )
              } else if (block.type === 'tool_use') {
                hasToolUse = true

                // Emit tool_call event for observability
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({
                      __type: 'tool_call',
                      name: block.name,
                      input: block.input,
                    })}\n\n`
                  )
                )

                // Emit card data for render_assessment_card so the client can
                // render the updated card inline in the chat
                if (block.name === 'render_assessment_card') {
                  controller.enqueue(
                    encoder.encode(
                      `data: ${JSON.stringify({
                        __type: 'card',
                        ...(block.input as Record<string, unknown>),
                      })}\n\n`
                    )
                  )
                }

                const result = await executeTool(
                  block.name,
                  block.input as Record<string, unknown>
                )

                // Emit tool_result event for observability
                let parsedResult: unknown = result
                try {
                  parsedResult = JSON.parse(result)
                } catch {
                  // keep raw string
                }
                controller.enqueue(
                  encoder.encode(
                    `data: ${JSON.stringify({
                      __type: 'tool_result',
                      name: block.name,
                      result: parsedResult,
                    })}\n\n`
                  )
                )

                toolResults.push({
                  type: 'tool_result' as const,
                  tool_use_id: block.id,
                  content: result,
                })
              }
            }

            if (!hasToolUse || response.stop_reason === 'end_turn') break

            // Batch all tool results into a single user message to satisfy the
            // alternating role constraint (multiple consecutive user messages
            // would cause a 400 from the API).
            currentMessages = [
              ...currentMessages,
              { role: 'assistant' as const, content: response.content },
              { role: 'user' as const, content: toolResults },
            ]
          }
        }

        // Only persist if the client is still connected
        const reply = tidyReply(fullAssistantText)
        if (!signal.aborted && reply) {
          await appendConversationMessage(conversation.id, 'assistant', reply)
        }

        if (!signal.aborted) {
          try { controller.enqueue(encoder.encode('data: [DONE]\n\n')) } catch { /* controller already closed */ }
        }
      } catch (err) {
        console.error('[per-item-chat] Error:', err)
        const errorMsg = err instanceof Error ? err.message : 'Unexpected error'
        try {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ __type: 'error', message: errorMsg })}\n\n`
            )
          )
        } catch { /* controller already closed */ }
      } finally {
        try { controller.close() } catch { /* already closed */ }
      }
    },
    cancel() {
      // Client disconnected — the abort signal handles in-flight cancellation
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
