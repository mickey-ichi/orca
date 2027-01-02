import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import { WorkspaceServer, type WorkspaceLaunch, type WorkspaceProbe } from './workspace-home-server'

const LAUNCH = { node: '/bin/node', main: '/code/main.ts' }

function setup(probes: WorkspaceProbe[], launch: WorkspaceLaunch | null = LAUNCH) {
  const child = Object.assign(new EventEmitter(), {
    stderr: new EventEmitter(),
    stdin: Object.assign(new EventEmitter(), { write: vi.fn() }),
    kill: vi.fn()
  })
  const spawn = vi.fn(() => child as unknown as ChildProcess)
  const onLost = vi.fn()
  const server = new WorkspaceServer({
    probe: async () => (probes.length > 1 ? probes.shift()! : probes[0]),
    readLaunch: async () => launch,
    spawn,
    wait: async () => {},
    onLost
  })
  return { server, child, spawn, onLost }
}

describe('WorkspaceServer', () => {
  it('uses a server that already runs and leaves it running when the app quits', async () => {
    const { server, child, spawn } = setup(['workspace'])
    expect(await server.ensure()).toEqual({ ok: true })
    server.stop()
    expect(spawn).not.toHaveBeenCalled()
    expect(child.kill).not.toHaveBeenCalled()
  })

  it('starts one server for calls that overlap, and stops it with the app', async () => {
    const { server, child, spawn, onLost } = setup(['nothing', 'nothing', 'workspace'])
    const answers = await Promise.all([server.ensure(), server.ensure()])
    expect(answers).toEqual([{ ok: true }, { ok: true }])
    expect(spawn).toHaveBeenCalledTimes(1)
    server.stop()
    child.emit('exit', 0)
    expect(child.kill).toHaveBeenCalledTimes(1)
    expect(onLost).not.toHaveBeenCalled()
  })

  it('says so when another program holds the port, and starts nothing', async () => {
    const { server, spawn } = setup(['something-else'])
    expect(await server.ensure()).toMatchObject({ ok: false, problem: 'port-taken' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('says so when Workspace was never set up', async () => {
    expect(await setup(['nothing'], null).server.ensure()).toMatchObject({ problem: 'not-set-up' })
  })

  it('reports what the server printed when it stops while starting', async () => {
    const { server, child, spawn, onLost } = setup(['nothing'])
    spawn.mockImplementation(() => {
      queueMicrotask(() => {
        child.stderr.emit('data', 'bad config\n')
        child.emit('exit', 1)
      })
      return child as unknown as ChildProcess
    })
    expect(await server.ensure()).toEqual({
      ok: false,
      problem: 'did-not-start',
      detail: 'bad config'
    })
    expect(onLost).not.toHaveBeenCalled()
  })

  it('gives each server it starts a new key over the pipe, and drops it with the server', async () => {
    const { server, child, spawn } = setup(['nothing', 'workspace', 'nothing', 'workspace'])
    expect(server.sendKey()).toBeNull()
    await server.ensure()
    const first = server.sendKey()
    expect(first).toMatch(/^[\w-]{43}$/)
    expect(child.stdin.write).toHaveBeenCalledWith(`${first}\n`)
    expect(JSON.stringify(spawn.mock.calls)).not.toContain(first)
    child.emit('exit', 1)
    expect(server.sendKey()).toBeNull()
    await server.ensure()
    expect(server.sendKey()).not.toBe(first)
    server.stop()
    expect(server.sendKey()).toBeNull()
  })

  it('has no key for a server it did not start', async () => {
    const { server } = setup(['workspace'])
    await server.ensure()
    expect(server.sendKey()).toBeNull()
  })

  it('tells once when a running server is lost', async () => {
    const { server, child, onLost } = setup(['nothing', 'workspace'])
    await server.ensure()
    child.emit('exit', 1)
    child.emit('error', new Error('late'))
    expect(onLost).toHaveBeenCalledTimes(1)
  })
})
