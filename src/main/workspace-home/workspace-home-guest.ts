import { session as electronSession, shell, type Session, type WebContents } from 'electron'
import {
  DNS_PREFETCH_DISABLED_ARGUMENT,
  ORCA_BROWSER_GUEST_WEB_PREFERENCES
} from '#shared/browser/guest-lifecycle/browser-guest-web-preferences'
import {
  WORKSPACE_HOME_BLANK,
  WORKSPACE_HOME_PARTITION
} from '#shared/private-build/workspace-home'
import {
  openNotificationClickRoute,
  resolveNotificationClickRoute
} from '../ipc/notifications/notification-click-route'
import {
  readWorkspaceLink,
  WORKSPACE_KEY_HEADER,
  WORKSPACE_ORIGIN,
  WORKSPACE_START_URL
} from './workspace-home-address'
import { workspaceServer } from './workspace-home-process'
import { problemPage, startingPage } from './workspace-home-status-page'
import { forwardWorkspaceHomeShortcuts } from './workspace-home-shortcuts'

const STARTING_PAGE_DELAY_MS = 300
const LOAD_ABORTED = -3

let guestSession: Session | null = null

/** The page may talk to its own server and nothing else, and gets no device, file or download access. */
function lockSession(session: Session): void {
  session.setPermissionRequestHandler((_contents, permission, answer) =>
    answer(permission === 'clipboard-sanitized-write')
  )
  session.setPermissionCheckHandler(
    (_contents, permission) => permission === 'clipboard-sanitized-write'
  )
  session.on('will-download', (event) => event.preventDefault())
  session.webRequest.onBeforeRequest((details, answer) =>
    answer({
      cancel: !details.url.startsWith(`${WORKSPACE_ORIGIN}/`) && !details.url.startsWith('data:')
    })
  )
  session.webRequest.onBeforeSendHeaders((details, answer) => {
    const key = workspaceServer.sendKey()
    const isCall = details.url.startsWith(`${WORKSPACE_ORIGIN}/api/`)
    answer({
      requestHeaders:
        key && isCall
          ? { ...details.requestHeaders, [WORKSPACE_KEY_HEADER]: key }
          : details.requestHeaders
    })
  })
}

/** `will-attach-webview`: true when this guest is ours, whether it was let in or refused. */
export function admitWorkspaceHome(
  event: { preventDefault: () => void },
  webPreferences: Electron.WebPreferences,
  params: Record<string, string>
): boolean {
  if (webPreferences.partition !== WORKSPACE_HOME_PARTITION) {
    return false
  }
  if (params.src !== WORKSPACE_HOME_BLANK) {
    event.preventDefault()
    return true
  }
  if (!guestSession) {
    guestSession = electronSession.fromPartition(WORKSPACE_HOME_PARTITION)
    lockSession(guestSession)
  }
  // Drop all the renderer asked for, so a preference Electron adds later cannot slip in. No preload at all.
  for (const key of Object.keys(webPreferences)) {
    if (key !== 'zoomFactor') {
      Reflect.deleteProperty(webPreferences, key)
    }
  }
  // Popups reach the handler below, which opens none.
  Object.assign(webPreferences, { disablePopups: false })
  Object.assign(webPreferences, ORCA_BROWSER_GUEST_WEB_PREFERENCES, {
    partition: WORKSPACE_HOME_PARTITION,
    additionalArguments: [DNS_PREFETCH_DISABLED_ARGUMENT],
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    plugins: false,
    navigateOnDragDrop: false,
    spellcheck: false
  } satisfies Electron.WebPreferences)
  delete params.preload
  return true
}

/** `did-attach-webview`: takes the guest when it is ours, and shows Workspace in it. */
export function attachWorkspaceHome(guest: WebContents, host: WebContents): boolean {
  if (!guestSession || guest.session !== guestSession) {
    return false
  }
  // Kept so a restart of the server or of the page's process returns to the same spot.
  let place = WORKSPACE_START_URL
  const load = (url: string): void => {
    if (!guest.isDestroyed()) {
      // A failed load is reported by did-fail-load; the promise only repeats it.
      void guest.loadURL(url).catch(() => {})
    }
  }
  const show = async (): Promise<void> => {
    const slow = setTimeout(() => load(startingPage()), STARTING_PAGE_DELAY_MS)
    const answer = await workspaceServer.ensure()
    clearTimeout(slow)
    load(answer.ok ? place : problemPage(answer.problem, answer.detail))
  }
  const follow = (url: string): void => {
    const link = readWorkspaceLink(url)
    if (link.kind === 'retry') {
      void show()
    } else if (link.kind === 'external') {
      void shell.openExternal(link.url)
    } else if (link.kind === 'agent') {
      const route = resolveNotificationClickRoute(link.worktreeId, link.paneKey, link.isChat)
      if (route) {
        void openNotificationClickRoute(route)
      }
    }
  }
  const remember = (url: string): void => {
    if (readWorkspaceLink(url).kind === 'page') {
      place = url
    }
  }

  guest.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  guest.setWindowOpenHandler(({ url }) => {
    follow(url)
    return { action: 'deny' }
  })
  guest.on('will-frame-navigate', (event) => {
    if (event.isMainFrame && readWorkspaceLink(event.url).kind === 'page') {
      return
    }
    event.preventDefault()
    if (event.isMainFrame) {
      follow(event.url)
    }
  })
  guest.on('will-redirect', (event) => {
    if (readWorkspaceLink(event.url).kind !== 'page') {
      event.preventDefault()
    }
  })
  guest.on('will-attach-webview', (event) => event.preventDefault())
  guest.on('did-navigate', (_event, url) => remember(url))
  guest.on('did-navigate-in-page', (_event, url, isMainFrame) => isMainFrame && remember(url))
  guest.on('did-fail-load', (_event, code, _text, url, isMainFrame) => {
    if (isMainFrame && code !== LOAD_ABORTED && readWorkspaceLink(url).kind === 'page') {
      load(problemPage('page-failed'))
    }
  })
  guest.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit') {
      void show()
    }
  })
  const stopShortcuts = forwardWorkspaceHomeShortcuts(guest, host)
  // The open page reconnects by itself when the server is back; only a server that stays down replaces it.
  const stopWatching = workspaceServer.onLost(async () => {
    const answer = await workspaceServer.ensure()
    if (!answer.ok) {
      load(problemPage(answer.problem, answer.detail))
    }
  })
  guest.once('destroyed', () => {
    stopShortcuts()
    stopWatching()
  })
  void show()
  return true
}
