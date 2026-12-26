import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'

// Each spawn of the fake CLI answers with the next scripted reply, and the
// prompt it was given (the last argument) is recorded.
const replies: string[] = []
const prompts: string[] = []

vi.mock('node:child_process', () => ({
  spawn: (_cmd: string, args: string[]) => {
    prompts.push(args[args.length - 1] ?? '')
    const text = replies.shift() ?? ''
    const proc = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      stdin: { end: () => {} },
      kill: () => {},
    })
    setTimeout(() => {
      const line = JSON.stringify({
        type: 'stream_event',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text } },
      })
      proc.stdout.emit('data', Buffer.from(line + '\n'))
      proc.emit('close', 0)
    }, 0)
    return proc
  },
}))

import { buildFollowUpPrompt, buildToolInstructions, runCliAgentLoop, tidyReply } from './claude-cli'

function fakeController() {
  const chunks: string[] = []
  const decoder = new TextDecoder()
  return {
    chunks,
    controller: {
      enqueue: (b: Uint8Array) => chunks.push(decoder.decode(b)),
    } as unknown as ReadableStreamDefaultController,
  }
}

/** The text the client was streamed, in order. */
function streamedText(chunks: string[]): string {
  return chunks
    .map((c) => JSON.parse(c.replace(/^data: /, '').trim()))
    .filter((v): v is string => typeof v === 'string')
    .join('')
}

describe('runCliAgentLoop', () => {
  beforeEach(() => {
    replies.length = 0
    prompts.length = 0
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('gives the follow-up round the whole conversation and its own turn so far', async () => {
    replies.push(
      'Renaming it now.\n\n<tool_call>\n{"name":"update_item_assessment","input":{"item_name":"German mandoline slicer"}}\n</tool_call>\n\n',
      ''
    )
    const { controller } = fakeController()
    const executeTool = vi.fn(async () => JSON.stringify({ ok: true, saved: { item_name: 'German mandoline slicer' } }))

    await runCliAgentLoop(
      'system',
      [
        { role: 'user', content: 'This is a mandoline' },
        { role: 'assistant', content: 'Thanks' },
        { role: 'user', content: 'Can you update the name please?' },
      ],
      [],
      'sonnet',
      controller,
      executeTool
    )

    expect(executeTool).toHaveBeenCalledWith('update_item_assessment', { item_name: 'German mandoline slicer' })
    expect(prompts).toHaveLength(2)
    const followUp = prompts[1]!
    expect(followUp).toContain('[USER]: Can you update the name please?')
    expect(followUp).toContain('[ASSISTANT]: Renaming it now.')
    expect(followUp).toContain('"saved":{"item_name":"German mandoline slicer"}')
  })

  it('returns exactly what it streamed, from every round, without tool calls', async () => {
    replies.push(
      'Updated.\n\n<tool_call>\n{"name":"update_item_assessment","input":{"verdict":"SHIP"}}\n</tool_call>\n\n\n\n',
      'The verdict did not save; I will try again.'
    )
    const { controller, chunks } = fakeController()
    const reply = await runCliAgentLoop(
      'system',
      [{ role: 'user', content: 'Ship it' }],
      [],
      'sonnet',
      controller,
      async () => JSON.stringify({ ok: false, saved: [] })
    )

    expect(reply).toBe('Updated.\n\nThe verdict did not save; I will try again.')
    expect(tidyReply(streamedText(chunks))).toBe(reply)
    expect(reply).not.toContain('tool_call')
  })
})

describe('buildFollowUpPrompt', () => {
  it('tells the model the user has read the turn so far', () => {
    const p = buildFollowUpPrompt('[USER]: hi', 'Hello', [{ tool: 't', result: { ok: true } }])
    expect(p.startsWith('[USER]: hi')).toBe(true)
    expect(p).toContain('[ASSISTANT]: Hello')
    expect(p).toContain('Result: {"ok":true}')
    expect(p).toMatch(/output nothing at all/)
  })
})

describe('tidyReply', () => {
  it('collapses the blank lines stripped tool calls leave behind', () => {
    expect(tidyReply('  Done.\n\n\n\n\n\nNext?  \n')).toBe('Done.\n\nNext?')
  })
})

describe('buildToolInstructions', () => {
  it('says the tools are called by writing a block, not found by searching', () => {
    // Without this the model searched its own tools, found none, and said
    // the card tool was unavailable: no card, nothing saved.
    const text = buildToolInstructions([])
    expect(text).toMatch(/NOT in your own tool list/)
    expect(text).toMatch(/Never say a tool is unavailable/)
  })
})
