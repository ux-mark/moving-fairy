/**
 * Claude CLI Backend — DEV mode subprocess wrapper.
 *
 * In development, this module replaces the Anthropic SDK with the `claude` CLI
 * subprocess. The CLI uses the developer's logged-in Claude subscription, so no
 * API key is required.
 *
 * In production, the SDK path is used with a real API key (sk-ant-api03-*).
 *
 * Ported from Job Fairy's claude_cli.py to TypeScript for Next.js.
 */

import { spawn as nodeSpawn } from 'node:child_process'

// Per-invocation CLI timeout. A safety net against a hung subprocess — override
// via CLAUDE_CLI_TIMEOUT_MS when long agent turns legitimately need more time.
const CLI_TIMEOUT_MS = Number(process.env.CLAUDE_CLI_TIMEOUT_MS) || 300_000

// ─── Mode detection ──────────────────────────────────────────────────────────

/**
 * Returns true when we should use the CLI subprocess instead of the SDK.
 *
 * - Dev mode uses the CLI by default (the developer's logged-in `claude`).
 * - Set FORCE_SDK=true to force the SDK path even in dev.
 * - Set FORCE_CLI=true to use the CLI from a *local* production server — e.g. a
 *   prod build running inside this container, where the `claude` CLI is logged
 *   in and no ANTHROPIC_API_KEY is configured. A real cloud deploy leaves
 *   FORCE_CLI unset and uses the SDK + API key.
 */
export function isCliMode(): boolean {
  if (process.env.FORCE_SDK === 'true') return false
  return (
    process.env.NODE_ENV === 'development' ||
    process.env.FORCE_CLI === 'true'
  )
}

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ToolDefinition {
  name: string
  description: string
  input_schema: {
    type: string
    properties: Record<string, unknown>
    required?: string[]
  }
}

interface ToolCall {
  name: string
  input: Record<string, unknown>
}

// ─── CLI invocation ──────────────────────────────────────────────────────────

/**
 * Call the claude CLI in --print mode and return the full response text.
 * Used for single-turn calls (e.g., light-assessment).
 */
export async function callCli(
  prompt: string,
  systemPrompt: string | null,
  model: string,
  options?: { addDirs?: string[] }
): Promise<string> {
  const args = buildCliArgs(systemPrompt, model, undefined, options?.addDirs)
  return spawnCli(args, prompt)
}

/**
 * Run the full agentic tool-use loop via CLI subprocess.
 * Mirrors runAislingLoop() but uses the CLI instead of the SDK.
 *
 * Yields SSE-formatted chunks to the controller so the frontend sees the
 * same event stream as the SDK path.
 */
export async function runCliAgentLoop(
  systemPrompt: string,
  messages: Array<{ role: string; content: string }>,
  tools: ToolDefinition[],
  model: string,
  controller: ReadableStreamDefaultController,
  executeTool: (name: string, input: Record<string, unknown>) => Promise<string>,
  extraAllowedTools?: string[],
  addDirs?: string[]
): Promise<string> {
  const encoder = new TextEncoder()
  let fullAssistantText = ''

  // Guard against writing to a closed stream. The client may disconnect
  // while the CLI subprocess is still running. Without this guard, the
  // enqueue() throws "Controller is already closed" as an uncaughtException,
  // crashing the Next.js dev server and triggering a full page reload.
  let streamClosed = false
  function safeEnqueue(data: string) {
    if (streamClosed) return
    try {
      controller.enqueue(encoder.encode(data))
    } catch {
      streamClosed = true
    }
  }

  // Prepend tool instructions so they get priority attention from the model.
  // With long system prompts (persona + country modules + shipping economics),
  // instructions at the end get lost — the model outputs plain text instead
  // of <tool_call> XML blocks.
  const toolInstructions = buildToolInstructions(tools)
  const fullSystemPrompt = toolInstructions + '\n\n' + systemPrompt

  // Each CLI invocation is a fresh process with no memory, so every round is
  // sent the whole conversation: the history, then everything the assistant
  // has said this turn (tool calls included), then the tool results. A round
  // sent only the tool results invents a reply about some other item, which
  // is what filled the chats with paragraphs about the wrong thing.
  const historyPrompt = buildCliPrompt(messages)
  let turnSoFar = ''
  let prompt = historyPrompt

  for (let round = 0; round < 10; round++) {
    const cmd = buildCliArgs(fullSystemPrompt, model, extraAllowedTools, addDirs)

    // Stream every round's displayable text, and keep exactly what was
    // streamed: what is saved to the conversation is what the user saw.
    let roundStarted = false
    const responseText = await spawnCliStreaming(cmd, prompt, (chunk) => {
      let text = chunk
      if (!roundStarted && round > 0 && fullAssistantText.trim()) {
        text = '\n\n' + text.replace(/^\s+/, '')
      }
      roundStarted = true
      fullAssistantText += text
      safeEnqueue(`data: ${JSON.stringify(text)}\n\n`)
    })
    turnSoFar += (turnSoFar ? '\n\n' : '') + responseText

    // Check for tool calls in the full response (they appear as <tool_call> XML)
    const toolCalls = extractToolCalls(responseText)

    if (toolCalls.length === 0) {
      break
    }

    // Emit tool_status so the frontend shows a loading indicator
    safeEnqueue(`data: ${JSON.stringify({ __type: 'tool_status', message: 'Updating card...' })}\n\n`)

    // Execute each tool call
    const toolResults: Array<{ tool: string; result: unknown }> = []

    for (const tc of toolCalls) {
      // Emit tool_call event for AI Logic panel
      const toolCallPayload = JSON.stringify({
        __type: 'tool_call',
        name: tc.name,
        input: tc.input,
      })
      safeEnqueue(`data: ${toolCallPayload}\n\n`)

      // Emit card data for render_assessment_card (same as SDK path)
      if (tc.name === 'render_assessment_card') {
        const cardPayload = JSON.stringify({ __type: 'card', ...tc.input })
        safeEnqueue(`data: ${cardPayload}\n\n`)
      }

      const result = await executeTool(tc.name, tc.input)

      // Emit tool_result event
      let parsedResult: unknown = result
      try {
        parsedResult = JSON.parse(result)
      } catch {
        // keep raw string
      }
      const toolResultPayload = JSON.stringify({
        __type: 'tool_result',
        name: tc.name,
        result: parsedResult,
      })
      safeEnqueue(`data: ${toolResultPayload}\n\n`)

      toolResults.push({ tool: tc.name, result: parsedResult })
    }

    // Clear tool_status now that execution is done
    safeEnqueue(`data: ${JSON.stringify({ __type: 'tool_status', message: null })}\n\n`)

    // Build next prompt: the conversation, this turn so far, the results
    prompt = buildFollowUpPrompt(historyPrompt, turnSoFar, toolResults)
  }

  return tidyReply(fullAssistantText)
}

/**
 * Tidy a reply for display and storage: stripped tool calls leave runs of
 * blank lines behind, and the reply should not start or end with space.
 */
export function tidyReply(text: string): string {
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

// ─── Internal helpers ────────────────────────────────────────────────────────

function buildCliArgs(systemPrompt: string | null, model: string, allowedTools?: string[], addDirs?: string[]): string[] {
  const cmd = [
    'claude',
    '--print',
    '--model',
    model,
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--no-session-persistence',
  ]

  if (systemPrompt) {
    cmd.push('--system-prompt', systemPrompt)
  }

  // Grant access to additional directories (e.g., /tmp for temp image files)
  if (addDirs && addDirs.length > 0) {
    cmd.push('--add-dir', ...addDirs)
  }

  // Block native CLI tools that could write to the project directory and
  // trigger Turbopack file watcher restarts. Keep the rest available so the
  // model stays in "tool mode" and follows <tool_call> XML instructions.
  // IMPORTANT: blocking too many tools causes the model to ignore our custom
  // tool instructions and output plain text instead of <tool_call> XML.
  // ToolSearch too: given it, the model went looking for our tools among its
  // own, found nothing, and reported the card tool "unavailable" instead of
  // writing the <tool_call> block.
  cmd.push('--disallowed-tools', 'Bash', 'Edit', 'Write', 'NotebookEdit', 'ToolSearch')

  if (allowedTools && allowedTools.length > 0) {
    // Auto-allow specified tools (e.g., Read for image viewing)
    cmd.push('--allowedTools', ...allowedTools)
  }

  return cmd
}

function cleanEnv(): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {}

  // Allowlist: only pass env vars the CLI genuinely needs.
  // Everything else is stripped to prevent the CLI from discovering
  // the Next.js project directory and writing files that trigger
  // Turbopack's file watcher (which causes a full dev server restart).
  const SAFE_PREFIXES = [
    'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TERM',
    'LANG', 'LC_', 'SSH_AUTH_SOCK', 'TMPDIR', 'XDG_',
    'ANTHROPIC_', 'CLAUDE_',
  ]
  const BLOCKED = new Set([
    'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT',
    'CLAUDE_PROJECT_DIR',
  ])

  for (const [key, value] of Object.entries(process.env)) {
    if (BLOCKED.has(key)) continue
    if (SAFE_PREFIXES.some((p) => key.startsWith(p))) {
      env[key] = value
    }
  }

  // Force CWD-related vars to /tmp so the CLI doesn't resolve
  // back to the Next.js project root
  env.PWD = '/tmp'

  return env
}

/**
 * Spawn the CLI and stream text deltas to a callback as they arrive.
 * Returns the full collected response text (including <tool_call> blocks).
 * The onTextDelta callback receives ONLY displayable text (not tool XML).
 */
function spawnCliStreaming(
  args: string[],
  prompt: string,
  onTextDelta: (chunk: string) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = cleanEnv()
    const command = args[0] ?? 'claude'
    const commandArgs = args.slice(1)
    // Pass prompt as a positional argument (after --) instead of via stdin.
    // This eliminates any stdin race condition where the subprocess might
    // exit before it reads the piped input (seen as empty responses on round 0).
    const fullArgs = [...commandArgs, '--', prompt]
    const totalArgBytes = fullArgs.reduce((n, a) => n + Buffer.byteLength(a, 'utf-8'), 0)
    console.log(`[claude-cli] Spawning: ${command} ${commandArgs.join(' ').slice(0, 200)}...`)
    console.log(`[claude-cli] cwd=/tmp, prompt length: ${prompt.length}, total arg bytes: ${totalArgBytes}`)
    // Run in /tmp with a sanitised env so the CLI doesn't write files
    // to the project dir (which would trigger Next.js dev server restarts)
    const proc = nodeSpawn(command, fullArgs, {
      env: env as NodeJS.ProcessEnv,
      cwd: '/tmp',
    })

    const timer = setTimeout(() => {
      proc.kill()
      reject(new Error(`Claude CLI timed out after ${CLI_TIMEOUT_MS / 1000}s`))
    }, CLI_TIMEOUT_MS)

    let fullText = ''
    let lineBuffer = ''
    let stderr = ''
    // Buffer for detecting tool call markers split across streaming chunks
    let pendingBuffer = ''
    // What kind of tool call we're currently inside (if any)
    let suppressMode: 'none' | 'xml' | 'bracket' = 'none'
    // Brace depth counter for bracket-format JSON detection
    let bracketDepth = 0

    const XML_OPEN = '<tool_call>'
    const XML_CLOSE = '</tool_call>'
    // Model sometimes outputs tool calls in [TOOL_NAME]{json} format instead of XML
    const BRACKET_MARKERS = ['[RENDER_ASSESSMENT_CARD]', '[UPDATE_ITEM_ASSESSMENT]']
    // All markers that we need to detect partial matches for at buffer end
    const ALL_MARKERS = [XML_OPEN, ...BRACKET_MARKERS]

    function processTextDelta(text: string) {
      fullText += text
      pendingBuffer += text
      drainPendingBuffer(false)
    }

    /**
     * Drain the pending buffer, emitting only displayable text.
     * When `final` is true (process exited), flush everything remaining.
     *
     * Handles two tool call formats:
     * 1. XML: <tool_call>{"name":"...", "input":{...}}</tool_call>
     * 2. Bracket: [RENDER_ASSESSMENT_CARD]{"item":"...", ...}
     *
     * Both formats can be split across multiple streaming chunks.
     */
    function drainPendingBuffer(final: boolean) {
      while (pendingBuffer.length > 0) {
        // ── Inside XML tool call: suppress until </tool_call> ──
        if (suppressMode === 'xml') {
          const closeIdx = pendingBuffer.indexOf(XML_CLOSE)
          if (closeIdx >= 0) {
            suppressMode = 'none'
            pendingBuffer = pendingBuffer.slice(closeIdx + XML_CLOSE.length)
            continue
          }
          if (final) { pendingBuffer = ''; return }
          return // wait for more data
        }

        // ── Inside bracket tool call: suppress until JSON braces balance ──
        if (suppressMode === 'bracket') {
          let i = 0
          for (; i < pendingBuffer.length; i++) {
            if (pendingBuffer[i] === '{') bracketDepth++
            else if (pendingBuffer[i] === '}') {
              bracketDepth--
              if (bracketDepth <= 0) {
                suppressMode = 'none'
                pendingBuffer = pendingBuffer.slice(i + 1)
                break
              }
            }
          }
          if (suppressMode === 'bracket') {
            if (final) { pendingBuffer = ''; return }
            return // wait for more data
          }
          continue
        }

        // ── Not inside any tool call — scan for openers ──

        // Check for XML <tool_call> tag
        const xmlIdx = pendingBuffer.indexOf(XML_OPEN)
        if (xmlIdx >= 0) {
          if (xmlIdx > 0) onTextDelta(pendingBuffer.slice(0, xmlIdx))
          suppressMode = 'xml'
          pendingBuffer = pendingBuffer.slice(xmlIdx + XML_OPEN.length)
          continue
        }

        // Check for bracket [TOOL_NAME] markers
        let bracketFound = false
        for (const marker of BRACKET_MARKERS) {
          const markerIdx = pendingBuffer.indexOf(marker)
          if (markerIdx >= 0) {
            if (markerIdx > 0) onTextDelta(pendingBuffer.slice(0, markerIdx))
            suppressMode = 'bracket'
            bracketDepth = 0
            pendingBuffer = pendingBuffer.slice(markerIdx + marker.length)
            bracketFound = true
            break
          }
        }
        if (bracketFound) continue

        // ── No complete marker found ──

        if (final) {
          if (pendingBuffer) onTextDelta(pendingBuffer)
          pendingBuffer = ''
          return
        }

        // Check if buffer ends with a partial match for any marker.
        // e.g. buffer ends with "<tool" (partial "<tool_call>") or
        // "[RENDER_" (partial "[RENDER_ASSESSMENT_CARD]")
        let holdBack = 0
        for (const marker of ALL_MARKERS) {
          for (let i = 1; i < marker.length && i <= pendingBuffer.length; i++) {
            if (marker.startsWith(pendingBuffer.slice(-i))) {
              holdBack = Math.max(holdBack, i)
            }
          }
        }

        if (holdBack > 0) {
          const safe = pendingBuffer.slice(0, -holdBack)
          if (safe) onTextDelta(safe)
          pendingBuffer = pendingBuffer.slice(-holdBack)
        } else {
          if (pendingBuffer) onTextDelta(pendingBuffer)
          pendingBuffer = ''
        }
        return
      }
    }

    function processEvent(event: Record<string, unknown>) {
      const eventType = event.type as string

      // With --include-partial-messages, events are wrapped in stream_event
      if (eventType === 'stream_event') {
        const inner = event.event as Record<string, unknown> | undefined
        if (inner) processEvent(inner)
        return
      }

      if (eventType === 'content_block_start') {
        // A new text block (e.g. after the CLI's own Read of the photo) would
        // otherwise run straight on from the last: "properly.You're right".
        const block = event.content_block as Record<string, unknown> | undefined
        if (block?.type === 'text' && fullText && !/\s$/.test(fullText)) {
          processTextDelta('\n\n')
        }
      } else if (eventType === 'content_block_delta') {
        const delta = event.delta as Record<string, unknown> | undefined
        if (delta?.type === 'text_delta') {
          processTextDelta(delta.text as string)
        }
      } else if (eventType === 'assistant') {
        const message = event.message as Record<string, unknown> | undefined
        const content = (message?.content as Array<Record<string, unknown>>) ?? []
        for (const block of content) {
          if (block.type === 'text') {
            const text = block.text as string
            // This is the final assembled message — only use if we missed deltas
            if (!fullText) {
              fullText = text
              onTextDelta(text)
            }
          }
        }
      } else if (eventType === 'result') {
        const resultText = event.result as string | undefined
        if (resultText && !fullText) {
          fullText = resultText
          onTextDelta(resultText)
        }
      }
    }

    function processLine(line: string) {
      const trimmed = line.trim()
      if (!trimmed) return

      let event: Record<string, unknown>
      try {
        event = JSON.parse(trimmed)
      } catch {
        return
      }

      processEvent(event)
    }

    if (proc.stdout) {
      proc.stdout.on('data', (data: Buffer) => {
        const raw = data.toString()
        // Log raw chunks while output is sparse — helps diagnose empty-response issues
        if (fullText.length < 500) {
          console.log(`[claude-cli] stdout chunk (${raw.length}b): ${raw.slice(0, 200)}`)
        }
        lineBuffer += raw
        const lines = lineBuffer.split('\n')
        // Keep the last partial line in the buffer
        lineBuffer = lines.pop() ?? ''
        for (const line of lines) {
          processLine(line)
        }
      })
    }

    if (proc.stderr) {
      proc.stderr.on('data', (data: Buffer) => {
        const chunk = data.toString()
        stderr += chunk
        // Log stderr in real-time so we see CLI warnings/errors in the terminal
        if (chunk.trim()) console.warn(`[claude-cli stderr] ${chunk.trim()}`)
      })
    }

    proc.on('close', (code: number | null) => {
      clearTimeout(timer)
      // Process any remaining buffered line
      if (lineBuffer.trim()) processLine(lineBuffer)
      // Flush any buffered text that was held back for partial tag detection
      drainPendingBuffer(true)

      console.log(`[claude-cli] Process exited with code ${code}, output length: ${fullText.length}`)
      if (stderr.trim()) console.log(`[claude-cli] stderr: ${stderr.trim().slice(0, 500)}`)
      if (fullText.length === 0) console.warn(`[claude-cli] WARNING: Empty response from CLI. lineBuffer remaining: "${lineBuffer.slice(0, 200)}"`)
      if (code !== 0) {
        reject(new Error(stderr.trim() || `CLI exited with code ${code}`))
        return
      }
      resolve(fullText)
    })

    proc.on('error', (err: Error) => {
      clearTimeout(timer)
      reject(new Error(`Failed to spawn claude CLI: ${err.message}`))
    })

    // Prompt is passed as a positional arg (fullArgs above); no stdin write needed.
    if (proc.stdin) {
      proc.stdin.end()
    }

  })
}

/**
 * Spawn the claude CLI, pipe prompt to stdin, return parsed response text.
 * Non-streaming — used for single-turn calls (light-assessment).
 */
function spawnCli(args: string[], prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = cleanEnv()
    const command = args[0] ?? 'claude'
    const commandArgs = args.slice(1)
    // Pass prompt as a positional argument (after --) instead of via stdin.
    const fullArgs = [...commandArgs, '--', prompt]
    const totalArgBytes = fullArgs.reduce((n, a) => n + Buffer.byteLength(a, 'utf-8'), 0)
    console.log(`[claude-cli:spawnCli] prompt length: ${prompt.length}, total arg bytes: ${totalArgBytes}`)
    // Run in /tmp with a sanitised env so the CLI doesn't write files
    // to the project dir (which would trigger Next.js dev server restarts)
    const proc = nodeSpawn(command, fullArgs, {
      env: env as NodeJS.ProcessEnv,
      cwd: '/tmp',
    })

    const timer = setTimeout(() => {
      proc.kill()
      reject(new Error(`Claude CLI timed out after ${CLI_TIMEOUT_MS / 1000}s`))
    }, CLI_TIMEOUT_MS)

    let stdout = ''
    let stderr = ''

    if (proc.stdout) {
      proc.stdout.on('data', (data: Buffer) => {
        stdout += data.toString()
      })
    }
    if (proc.stderr) {
      proc.stderr.on('data', (data: Buffer) => {
        stderr += data.toString()
      })
    }

    proc.on('close', (code: number | null) => {
      clearTimeout(timer)
      if (code !== 0) {
        reject(new Error(stderr.trim() || `CLI exited with code ${code}`))
        return
      }
      resolve(parseStreamJson(stdout))
    })

    proc.on('error', (err: Error) => {
      clearTimeout(timer)
      reject(new Error(`Failed to spawn claude CLI: ${err.message}`))
    })

    // Prompt is passed as a positional arg (fullArgs above); no stdin write needed.
    if (proc.stdin) {
      proc.stdin.end()
    }

  })
}

/**
 * Parse stream-json output from the claude CLI into text.
 */
function parseStreamJson(output: string): string {
  const textParts: string[] = []

  for (const line of output.trim().split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue

    let event: Record<string, unknown>
    try {
      event = JSON.parse(trimmed)
    } catch {
      continue
    }

    const eventType = event.type as string

    if (eventType === 'assistant') {
      const message = event.message as Record<string, unknown> | undefined
      const content = (message?.content as Array<Record<string, unknown>>) ?? []
      for (const block of content) {
        if (block.type === 'text') {
          textParts.push(block.text as string)
        }
      }
    } else if (eventType === 'content_block_delta') {
      const delta = event.delta as Record<string, unknown> | undefined
      if (delta?.type === 'text_delta') {
        textParts.push(delta.text as string)
      }
    } else if (eventType === 'result') {
      const resultText = event.result as string | undefined
      if (resultText && textParts.length === 0) {
        textParts.push(resultText)
      }
    }
  }

  return textParts.join('')
}

/**
 * Convert SDK-format messages into a single text prompt for the CLI.
 */
function buildCliPrompt(
  messages: Array<{ role: string; content: string }>
): string {
  return messages
    .map((m) => `[${m.role.toUpperCase()}]: ${m.content}`)
    .join('\n\n')
}

/**
 * Build tool usage instructions to append to the system prompt.
 * The model outputs tool calls as <tool_call> JSON blocks.
 * Exported so single-turn callers (assess-item) can reuse the exact
 * same instruction text the agent loop uses.
 */
export function buildToolInstructions(tools: ToolDefinition[]): string {
  let instructions =
    '\n\n--- TOOL USE INSTRUCTIONS (MANDATORY) ---\n' +
    'CRITICAL: You MUST call tools using <tool_call> XML tags. NEVER output tool ' +
    'data as plain text, markdown tables, or inline descriptions.\n\n' +
    'The tools below are NOT in your own tool list, and you will not find them by ' +
    'searching: you call them by writing a <tool_call> block in your reply, and the ' +
    'app reads it and runs the tool. They are always available this way. Never say a ' +
    'tool is unavailable; write the <tool_call> block.\n\n' +
    'Format — wrap a JSON object in <tool_call> tags:\n\n' +
    '<tool_call>\n' +
    '{"name": "tool_name", "input": {"param1": "value1"}}\n' +
    '</tool_call>\n\n' +
    'You may output multiple <tool_call> blocks. After outputting tool calls, ' +
    'STOP and wait for the results.\n\n' +
    'Available tools:\n\n'

  for (const t of tools) {
    instructions += `### ${t.name}\n`
    instructions += `${t.description}\n`
    const required = t.input_schema.required ?? []
    const props = t.input_schema.properties ?? {}
    if (Object.keys(props).length > 0) {
      instructions += 'Parameters:\n'
      for (const [pname, pdef] of Object.entries(props)) {
        const def = pdef as Record<string, unknown>
        const reqMarker = required.includes(pname) ? ' (required)' : ''
        const desc = (def.description as string) ?? (def.type as string) ?? 'any'
        instructions += `  - ${pname}: ${desc}${reqMarker}\n`
      }
    }
    instructions += '\n'
  }

  instructions += '--- END TOOL USE INSTRUCTIONS ---\n'
  return instructions
}

/**
 * Extract tool calls from response text.
 * Supports two formats the model may use:
 * 1. XML: <tool_call>{"name":"tool_name", "input":{...}}</tool_call>
 * 2. Bracket: [RENDER_ASSESSMENT_CARD]{...}  (tool name as header, raw input JSON)
 */
function extractToolCalls(responseText: string): ToolCall[] {
  // Try XML format first
  const xmlCalls = extractXmlToolCalls(responseText)
  if (xmlCalls.length > 0) return xmlCalls

  // Fall back to bracket format
  return extractBracketToolCalls(responseText)
}

function extractXmlToolCalls(responseText: string): ToolCall[] {
  const toolCalls: ToolCall[] = []
  const pattern = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g
  let match

  while ((match = pattern.exec(responseText)) !== null) {
    try {
      const raw = match[1] ?? ''
      const tc = JSON.parse(raw.trim()) as { name: string; input?: Record<string, unknown> }
      if (tc.name) {
        toolCalls.push({
          name: tc.name,
          input: tc.input ?? {},
        })
      }
    } catch {
      console.warn('[claude-cli] Failed to parse tool call JSON:', match[1]?.slice(0, 100))
    }
  }

  return toolCalls
}

/**
 * Extract bracket-format tool calls: [TOOL_NAME]{json...}
 * The model sometimes uses this format instead of XML tags.
 * The JSON is the raw tool input (not wrapped in {"name","input"}).
 */
function extractBracketToolCalls(responseText: string): ToolCall[] {
  const results: ToolCall[] = []
  const TOOL_MAP: Record<string, string> = {
    'RENDER_ASSESSMENT_CARD': 'render_assessment_card',
    'UPDATE_ITEM_ASSESSMENT': 'update_item_assessment',
  }

  for (const [upperName, lowerName] of Object.entries(TOOL_MAP)) {
    const marker = `[${upperName}]`
    let searchFrom = 0
    let idx = responseText.indexOf(marker, searchFrom)

    while (idx >= 0) {
      const afterMarker = responseText.slice(idx + marker.length)
      const braceStart = afterMarker.indexOf('{')
      if (braceStart >= 0) {
        // Count braces to find the complete JSON object
        let depth = 0
        let braceEnd = -1
        for (let i = braceStart; i < afterMarker.length; i++) {
          if (afterMarker[i] === '{') depth++
          else if (afterMarker[i] === '}') {
            depth--
            if (depth === 0) {
              braceEnd = i + 1
              break
            }
          }
        }
        if (braceEnd > braceStart) {
          try {
            const json = JSON.parse(afterMarker.slice(braceStart, braceEnd))
            results.push({ name: lowerName, input: json })
          } catch {
            console.warn(`[claude-cli] Failed to parse bracket tool call JSON for ${upperName}`)
          }
        }
      }
      searchFrom = idx + 1
      idx = responseText.indexOf(marker, searchFrom)
    }
  }

  return results
}


/**
 * Build the prompt for the round after tool calls: the whole conversation,
 * the assistant's turn so far (as the user saw it, plus its tool calls), and
 * the results. The user has already read the turn so far, so the model is
 * asked to add only what the results change.
 */
export function buildFollowUpPrompt(
  historyPrompt: string,
  turnSoFar: string,
  toolResults: Array<{ tool: string; result: unknown }>
): string {
  const parts = [
    historyPrompt,
    '',
    `[ASSISTANT]: ${turnSoFar}`,
    '',
    '[TOOL RESULTS]:',
  ]
  for (const tr of toolResults) {
    parts.push(`Tool: ${tr.tool}`)
    parts.push(`Result: ${JSON.stringify(tr.result)}`)
    parts.push('')
  }
  parts.push(
    'The user has already read your reply above; you are continuing that same reply, about the same item. ' +
      'Do not repeat it, summarise it or start a new one. ' +
      'If every result is ok and saved what you said, output nothing at all. ' +
      'If a result failed, or saved less than you told the user, say so in one or two sentences and what you will do. ' +
      'Make further tool calls only if a result shows one is needed.'
  )
  return parts.join('\n')
}
