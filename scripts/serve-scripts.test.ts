// @vitest-environment node
//
// The live area's start script and the by-hand serve script share a container
// with dev, work-item previews and other repos' servers. These tests hold the
// two promises that keep them from harming those: start-live.sh needs the port
// Code Fairy gives it, and serve.sh frees only its own port.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const here = __dirname
const startLive = resolve(here, 'start-live.sh')
const serve = resolve(here, 'serve.sh')

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const s = createServer()
    s.once('error', fail)
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      s.close(() => done(port))
    })
  })
}

// A listener in its own process, so freeing its port cannot reach the test.
function listener(port: number): Promise<ChildProcess> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [
      '-e',
      `require('net').createServer().listen(${port}, '127.0.0.1', () => console.log('up'))`,
    ])
    child.once('error', fail)
    child.stdout?.once('data', () => done(child))
  })
}

function alive(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null
}

const children: ChildProcess[] = []
afterEach(() => {
  for (const c of children.splice(0)) if (alive(c)) c.kill('SIGKILL')
})

describe('start-live.sh', () => {
  it('refuses to start without PORT, before building anything', () => {
    const env = { ...process.env }
    delete env.PORT
    const run = spawnSync('bash', [startLive], { env, encoding: 'utf8' })
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('PORT is not set')
    expect(run.stdout).not.toContain('Building')
  })

  it('refuses an empty PORT too', () => {
    const run = spawnSync('bash', [startLive], {
      env: { ...process.env, PORT: '' },
      encoding: 'utf8',
    })
    expect(run.status).toBe(1)
  })

  it('runs Aisling through the CLI and binds every interface on $PORT', () => {
    const text = readFileSync(startLive, 'utf8')
    expect(text).toContain('export FORCE_CLI=true')
    expect(text).toContain('next start --hostname 0.0.0.0 --port "${PORT}"')
  })

  // Starting is not deploying: a container restart must serve what the last
  // promotion built, so the build lives in the promotion's install step.
  it('never builds', () => {
    const code = readFileSync(startLive, 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n')
    expect(code).not.toMatch(/next build|npm (ci|install)|pnpm (i|install)\b/)
  })

  it('refuses to start when there is no build, and says a promotion makes one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'start-live-'))
    try {
      mkdirSync(join(dir, 'scripts'))
      copyFileSync(startLive, join(dir, 'scripts', 'start-live.sh'))
      const run = spawnSync('bash', [join(dir, 'scripts', 'start-live.sh')], {
        env: { ...process.env, PORT: '3999' },
        encoding: 'utf8',
      })
      expect(run.status).toBe(1)
      expect(run.stderr).toContain('no production build')
      expect(run.stderr).toContain('Promote')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('.fairy-release.json, the live area', () => {
  const release = JSON.parse(readFileSync(resolve(here, '..', '.fairy-release.json'), 'utf8'))
  const live = release.deployed_areas.find((a: { name: string }) => a.name === 'live')

  it('builds in the install step, from the committed lockfile', () => {
    expect(live.steps.install.command).toBe('npm ci && npx next build')
  })

  it('runs no migration on promotion, and says they are applied by hand', () => {
    expect(live.steps.migrate.command).toBeUndefined()
    expect(live.steps.migrate.not_applicable).toMatch(/by hand/)
    expect(live.steps.migrate.not_applicable).not.toMatch(/REPLACE ME/)
  })
})

describe('serve.sh', () => {
  it('frees its own port and leaves another server alone', async () => {
    const mine = await freePort()
    const other = await freePort()
    const onMine = await listener(mine)
    const onOther = await listener(other)
    children.push(onMine, onOther)

    // An unknown mode frees the port, then stops at the usage line, so no
    // Next.js server is started.
    const run = spawnSync('bash', [serve, 'no-such-mode'], {
      env: { ...process.env, PORT: String(mine) },
      encoding: 'utf8',
    })
    expect(run.status).toBe(1)
    await new Promise((r) => setTimeout(r, 200))

    expect(alive(onMine)).toBe(false)
    expect(alive(onOther)).toBe(true)
  }, 15_000)
})

describe('neither script sweeps other processes', () => {
  it.each([startLive, serve])('%s has no pkill, killall or lsof', (file) => {
    const code = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n')
    expect(code).not.toMatch(/\b(pkill|killall|lsof)\b/)
  })
})
