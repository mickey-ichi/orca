import type { WebContents } from 'electron'
import type { KeybindingOverrides } from '#shared/keybindings/types'
import { setupGuestShortcutForwarding } from '../browser/guest-lifecycle/input/shortcuts/browser-guest-shortcut-forwarding'
import { isTrustedBrowserRenderer } from '../ipc/browser/browser-renderer-trust'
import { mainProcessState } from '../startup/main-process-state'

// Workspace has its own two columns, so these two chords stay with its page instead of moving Orca's hidden ones.
const PAGE_KEEPS: KeybindingOverrides = { 'sidebar.left.toggle': [], 'sidebar.right.toggle': [] }

/** A focused guest swallows keys, so Orca's own shortcuts are handed back to its window. */
export function forwardWorkspaceHomeShortcuts(guest: WebContents, host: WebContents): () => void {
  return setupGuestShortcutForwarding({
    browserTabId: `workspace-home:${guest.id}`,
    guest,
    resolveRenderer: () => (host.isDestroyed() ? null : host),
    isLocalRenderer: isTrustedBrowserRenderer,
    getKeybindings: () => ({
      ...mainProcessState.core.keybindings?.getOverrides(),
      ...PAGE_KEEPS
    }),
    browserPage: false
  })
}
