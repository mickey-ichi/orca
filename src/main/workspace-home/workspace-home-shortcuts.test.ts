import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../startup/main-process-state', () => ({
  mainProcessState: { core: { keybindings: { getOverrides: () => ({}) } } }
}))
vi.mock('../ipc/browser/browser-renderer-trust', () => ({ isTrustedBrowserRenderer: () => true }))

import { forwardWorkspaceHomeShortcuts } from './workspace-home-shortcuts'

function press(key: string) {
  const guest = Object.assign(new EventEmitter(), { id: 7, isDestroyed: () => false })
  const send = vi.fn()
  const host = { isDestroyed: () => false, send }
  const stop = forwardWorkspaceHomeShortcuts(
    guest as unknown as WebContents,
    host as unknown as WebContents
  )
  const mac = process.platform === 'darwin'
  const event = { preventDefault: vi.fn(), defaultPrevented: false }
  guest.emit('before-input-event', event, {
    type: 'keyDown',
    key,
    code: `Key${key.toUpperCase()}`,
    meta: mac,
    control: !mac,
    shift: false,
    alt: false,
    isAutoRepeat: false
  })
  stop()
  return { sent: send.mock.calls.length > 0, kept: event.preventDefault.mock.calls.length === 0 }
}

describe('Workspace shortcuts', () => {
  it("hands Orca's own chords back to Orca", () => {
    expect(press('k')).toEqual({ sent: true, kept: false })
  })
  it('leaves the column chords to the Workspace page', () => {
    expect(press('b')).toEqual({ sent: false, kept: true })
    expect(press('l')).toEqual({ sent: false, kept: true })
  })
})
