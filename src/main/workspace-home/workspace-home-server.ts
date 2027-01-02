import { randomBytes } from 'node:crypto'
import type { ChildProcess } from 'node:child_process'

/** Written by the Workspace server itself each time it starts, so the app needs no path of its own. */
export type WorkspaceLaunch = { node: string; main: string }
export type WorkspaceProbe = 'workspace' | 'something-else' | 'nothing'
export type WorkspaceServerProblem = 'not-set-up' | 'port-taken' | 'did-not-start'
export type WorkspaceServerAnswer =
  | { ok: true }
  | { ok: false; problem: WorkspaceServerProblem; detail: string }

type WorkspaceServerDeps = {
  probe: () => Promise<WorkspaceProbe>
  readLaunch: () => Promise<WorkspaceLaunch | null>
  spawn: (launch: WorkspaceLaunch) => ChildProcess
  wait: (ms: number) => Promise<void>
  /** Our own server stopped without being asked to. */
  onLost: () => void
}

const START_TRIES = 75
const START_WAIT_MS = 200
const ERROR_TAIL_CHARS = 600

/** Uses a Workspace server that already runs, else starts one and stops it with the app. */
export class WorkspaceServer {
  private child: ChildProcess | null = null
  private starting: Promise<WorkspaceServerAnswer> | null = null
  private stopped = false
  private key: string | null = null

  constructor(private readonly deps: WorkspaceServerDeps) {}

  ensure(): Promise<WorkspaceServerAnswer> {
    this.starting ??= this.start().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  /** Lets our page send. Only for a server we started: one that already ran never got a key. */
  sendKey(): string | null {
    return this.key
  }

  stop(): void {
    this.stopped = true
    this.key = null
    this.child?.kill()
    this.child = null
  }

  private async start(): Promise<WorkspaceServerAnswer> {
    const found = await this.deps.probe()
    if (found === 'workspace') {
      return { ok: true }
    }
    if (found === 'something-else') {
      return { ok: false, problem: 'port-taken', detail: '' }
    }
    const launch = await this.deps.readLaunch()
    if (!launch || this.stopped) {
      return { ok: false, problem: 'not-set-up', detail: '' }
    }
    // A child that is alive but silent would keep the port from its replacement.
    this.child?.kill()
    return this.launch(launch)
  }

  private async launch(launch: WorkspaceLaunch): Promise<WorkspaceServerAnswer> {
    const child = this.deps.spawn(launch)
    this.child = child
    // A new key for every start, over the pipe only: arguments, variables and files can be read by other programs.
    const key = randomBytes(32).toString('base64url')
    this.key = key
    child.stdin?.on('error', () => {})
    child.stdin?.write(`${key}\n`)
    const run = { ended: false, ready: false, said: '' }
    const end = (why: string): void => {
      if (run.ended) {
        return
      }
      run.ended = true
      run.said ||= why
      const current = this.child === child
      if (current) {
        this.child = null
        this.key = null
      }
      if (current && run.ready && !this.stopped) {
        this.deps.onLost()
      }
    }
    child.stderr?.on('data', (chunk: unknown) => {
      run.said = `${run.said}${String(chunk)}`.slice(-ERROR_TAIL_CHARS)
    })
    child.once('error', (error) => end(error.message))
    child.once('exit', (code) => end(`exit ${code}`))
    for (let tries = 0; tries < START_TRIES && !run.ended; tries++) {
      await this.deps.wait(START_WAIT_MS)
      if (!run.ended && (await this.deps.probe()) === 'workspace') {
        run.ready = true
        return { ok: true }
      }
    }
    if (!run.ended) {
      child.kill()
    }
    return { ok: false, problem: 'did-not-start', detail: run.said.trim() }
  }
}
