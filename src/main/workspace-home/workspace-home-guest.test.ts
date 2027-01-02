import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  openExternal: vi.fn(async () => {}),
  openRoute: vi.fn(async () => {}),
  ensure: vi.fn(),
  sendKey: vi.fn((): string | null => null),
  session: {
    setPermissionRequestHandler: vi.fn(),
    setPermissionCheckHandler: vi.fn(),
    on: vi.fn(),
    webRequest: { onBeforeRequest: vi.fn(), onBeforeSendHeaders: vi.fn() }
  }
}))

vi.mock('electron', () => ({
  session: { fromPartition: () => mocks.session },
  shell: { openExternal: mocks.openExternal }
}))
vi.mock('./workspace-home-process', () => ({
  workspaceServer: { ensure: mocks.ensure, sendKey: mocks.sendKey, onLost: () => () => {} }
}))
vi.mock('./workspace-home-shortcuts', () => ({ forwardWorkspaceHomeShortcuts: () => () => {} }))
vi.mock('../ipc/notifications/notification-click-route', () => ({
  resolveNotificationClickRoute: (...ids: unknown[]) => ids,
  openNotificationClickRoute: mocks.openRoute
}))

import { admitWorkspaceHome, attachWorkspaceHome } from './workspace-home-guest'

// The session is locked once, on the first guest.
admit()
const lockedRequestHandler = mocks.session.webRequest.onBeforeRequest.mock.calls[0][0]
const addHeaders = mocks.session.webRequest.onBeforeSendHeaders.mock.calls[0][0]

const START = 'http://127.0.0.1:4870/?app=1'

function admit(src = 'about:blank', asked: Record<string, unknown> = {}) {
  const event = { preventDefault: vi.fn() }
  const preferences = { partition: 'workspace-home', ...asked } as Electron.WebPreferences
  const params: Record<string, string> = { src, preload: 'file:///evil.js' }
  return { taken: admitWorkspaceHome(event, preferences, params), event, preferences, params }
}

function attach() {
  admit()
  let openWindow: (details: { url: string }) => { action: string } = () => ({ action: 'none' })
  const guest = Object.assign(new EventEmitter(), {
    session: mocks.session,
    isDestroyed: () => false,
    loadURL: vi.fn(async (_url: string) => {}),
    setWebRTCIPHandlingPolicy: vi.fn(),
    setWindowOpenHandler: (handler: typeof openWindow) => {
      openWindow = handler
    }
  })
  const taken = attachWorkspaceHome(guest as unknown as WebContents, {} as WebContents)
  const go = (url: string, isMainFrame = true) => {
    const event = { url, isMainFrame, preventDefault: vi.fn() }
    guest.emit('will-frame-navigate', event)
    return event.preventDefault.mock.calls.length > 0
  }
  return { guest, taken, go, open: (url: string) => openWindow({ url }) }
}

describe('Workspace guest', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.ensure.mockResolvedValue({ ok: true })
  })

  it('pins its own preferences and drops a preload the renderer asks for', () => {
    const { taken, event, preferences, params } = admit('about:blank', {
      preload: '/evil.js',
      nodeIntegration: true,
      sandbox: false,
      webSecurity: false
    })
    expect(taken).toBe(true)
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(preferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false
    })
    expect(preferences.preload).toBeUndefined()
    expect(params.preload).toBeUndefined()
  })

  it('refuses an address chosen by the renderer and leaves other guests alone', () => {
    expect(admit('https://example.com/').event.preventDefault).toHaveBeenCalled()
    expect(admit('about:blank', { partition: 'persist:other' }).taken).toBe(false)
  })

  it('lets requests reach only the Workspace server', () => {
    const allowed = (url: string) => {
      const answer = vi.fn()
      lockedRequestHandler({ url }, answer)
      return answer.mock.calls[0][0].cancel === false
    }
    expect(allowed('http://127.0.0.1:4870/app.js')).toBe(true)
    expect(allowed('http://127.0.0.1:48700/app.js')).toBe(false)
    expect(allowed('https://example.com/x')).toBe(false)
    expect(allowed('file:///etc/passwd')).toBe(false)
  })

  it('adds the send key to calls of the Workspace server only, and none when there is no key', () => {
    const sent = (url: string) => {
      const answer = vi.fn()
      addHeaders({ url, requestHeaders: { Accept: '*/*' } }, answer)
      return answer.mock.calls[0][0].requestHeaders
    }
    mocks.sendKey.mockReturnValue('secret')
    expect(sent('http://127.0.0.1:4870/api/reply')).toEqual({
      Accept: '*/*',
      'x-workspace-key': 'secret'
    })
    expect(sent('http://127.0.0.1:4870/app.js')).toEqual({ Accept: '*/*' })
    expect(sent('http://127.0.0.1:48700/api/reply')).toEqual({ Accept: '*/*' })
    expect(sent('https://example.com/api/reply')).toEqual({ Accept: '*/*' })
    mocks.sendKey.mockReturnValue(null)
    expect(sent('http://127.0.0.1:4870/api/reply')).toEqual({ Accept: '*/*' })
  })

  it('loads Workspace, and after a failure returns to the page that was open', async () => {
    const { guest, taken, go } = attach()
    expect(taken).toBe(true)
    await vi.waitFor(() => expect(guest.loadURL).toHaveBeenCalledWith(START))
    guest.emit('did-navigate-in-page', {}, `${START}#/agents`, true)
    mocks.ensure.mockResolvedValueOnce({ ok: false, problem: 'did-not-start', detail: '<b>x</b>' })
    go('workspace-app://retry')
    await vi.waitFor(() => expect(guest.loadURL.mock.lastCall?.[0]).toMatch(/^data:text\/html/))
    expect(decodeURIComponent(guest.loadURL.mock.lastCall![0])).not.toContain('<b>x</b>')
    go('workspace-app://retry')
    await vi.waitFor(() => expect(guest.loadURL.mock.lastCall?.[0]).toBe(`${START}#/agents`))
  })

  it('opens web links in the browser, an agent in Orca, and no window of its own', () => {
    const { go, open } = attach()
    expect(go(START)).toBe(false)
    expect(go('https://example.com/a')).toBe(true)
    expect(mocks.openExternal).toHaveBeenCalledWith('https://example.com/a')
    expect(open('https://example.com/b')).toEqual({ action: 'deny' })
    expect(go('workspace-app://agent?worktree=w&pane=p')).toBe(true)
    expect(mocks.openRoute).toHaveBeenCalledWith(['w', 'p', false])
    expect(go('file:///etc/passwd')).toBe(true)
    expect(mocks.openExternal).toHaveBeenCalledTimes(2)
  })

  it('ignores links from a frame inside the page', () => {
    const { go } = attach()
    expect(go('workspace-app://agent?worktree=w&pane=p', false)).toBe(true)
    expect(go('https://example.com/a', false)).toBe(true)
    expect(mocks.openRoute).not.toHaveBeenCalled()
    expect(mocks.openExternal).not.toHaveBeenCalled()
  })
})
