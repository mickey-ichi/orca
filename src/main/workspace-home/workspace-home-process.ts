import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { app } from 'electron'
import { isPlainRecord } from '#shared/validation/plain-record'
import { WORKSPACE_ORIGIN } from './workspace-home-address'
import { WorkspaceServer, type WorkspaceLaunch, type WorkspaceProbe } from './workspace-home-server'

const PROBE_TIMEOUT_MS = 2_000
const COMMON_BIN_DIRS = [
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/usr/bin',
  '/bin',
  '/usr/sbin',
  '/sbin'
]

/** The Workspace server's own folder: its settings, and how it was last started. */
const workspaceFolder = (): string =>
  process.env.WORKSPACE_HOME ?? join(app.getPath('appData'), 'Workspace')

async function probe(): Promise<WorkspaceProbe> {
  try {
    const answer = await fetch(`${WORKSPACE_ORIGIN}/api/hello`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    })
    const said: unknown = await answer.json().catch(() => null)
    return isPlainRecord(said) && said.app === 'workspace' ? 'workspace' : 'something-else'
  } catch (error) {
    // Slow is not free: starting a second server on a busy port would only fail.
    return error instanceof Error && error.name === 'TimeoutError' ? 'something-else' : 'nothing'
  }
}

async function readLaunch(): Promise<WorkspaceLaunch | null> {
  try {
    const saved: unknown = JSON.parse(
      await readFile(join(workspaceFolder(), 'launch.json'), 'utf8')
    )
    if (!isPlainRecord(saved)) {
      return null
    }
    const { node, main } = saved
    return typeof node === 'string' &&
      typeof main === 'string' &&
      isAbsolute(node) &&
      isAbsolute(main)
      ? { node, main }
      : null
  } catch {
    return null
  }
}

/** Only what the server needs: variables of an agent session would send its commands to the wrong account. */
function serverEnv(launch: WorkspaceLaunch): NodeJS.ProcessEnv {
  return {
    HOME: homedir(),
    USER: process.env.USER,
    PATH: [dirname(launch.node), ...COMMON_BIN_DIRS].join(delimiter),
    WORKSPACE_HOME: workspaceFolder(),
    // The server quits when this pipe closes, so even a crash of the app leaves nothing behind.
    WORKSPACE_PARENT: 'stdin',
    ORCA_USER_DATA_PATH: app.getPath('userData'),
    ...(app.isPackaged ? { WORKSPACE_ORCA_BIN: join(process.resourcesPath, 'bin', 'orca') } : {})
  }
}

const lostListeners = new Set<() => void>()

const server = new WorkspaceServer({
  probe,
  readLaunch,
  spawn: (launch) =>
    spawn(launch.node, [launch.main], {
      env: serverEnv(launch),
      stdio: ['pipe', 'ignore', 'pipe']
    }),
  wait: async (ms) => wait(ms),
  onLost: () => lostListeners.forEach((listener) => listener())
})

app.once('will-quit', () => server.stop())

export const workspaceServer = {
  ensure: () => server.ensure(),
  sendKey: () => server.sendKey(),
  onLost(listener: () => void): () => void {
    lostListeners.add(listener)
    return () => lostListeners.delete(listener)
  }
}
