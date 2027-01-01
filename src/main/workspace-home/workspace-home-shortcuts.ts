import type { WebContents } from 'electron'
import { setupGuestShortcutForwarding } from '../browser/guest-lifecycle/input/shortcuts/browser-guest-shortcut-forwarding'
import { isTrustedBrowserRenderer } from '../ipc/browser/browser-renderer-trust'
import { mainProcessState } from '../startup/main-process-state'

/** A focused guest swallows keys, so Orca's own shortcuts are handed back to its window. */
export function forwardWorkspaceHomeShortcuts(guest: WebContents, host: WebContents): () => void {
  return setupGuestShortcutForwarding({
    browserTabId: `workspace-home:${guest.id}`,
    guest,
    resolveRenderer: () => (host.isDestroyed() ? null : host),
    isLocalRenderer: isTrustedBrowserRenderer,
    getKeybindings: () => mainProcessState.core.keybindings?.getOverrides(),
    browserPage: false
  })
}
