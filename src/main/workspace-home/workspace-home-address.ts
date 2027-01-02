import { chatPaneKeySessionId } from '#shared/agent-session/view/chat-pane-address'

export const WORKSPACE_ORIGIN = 'http://127.0.0.1:4870'
/** Carries the send key. Added here in main, so neither the page nor another browser ever holds it. */
export const WORKSPACE_KEY_HEADER = 'x-workspace-key'
/** `app=1` tells the page it runs inside the app, so an agent opens here and not as a page. */
export const WORKSPACE_START_URL = `${WORKSPACE_ORIGIN}/?app=1`

export type WorkspaceLink =
  | { kind: 'page' }
  | { kind: 'agent'; worktreeId: string; paneKey: string; isChat: boolean }
  | { kind: 'retry' }
  | { kind: 'external'; url: string }
  | { kind: 'refused' }

const MAX_ID_CHARS = 4096

/** Everything the page can ask for is one of these; it has no other way to reach the app. */
export function readWorkspaceLink(raw: string): WorkspaceLink {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { kind: 'refused' }
  }
  if (url.origin === WORKSPACE_ORIGIN) {
    return { kind: 'page' }
  }
  if (url.protocol === 'workspace-app:') {
    if (url.hostname === 'retry') {
      return { kind: 'retry' }
    }
    const worktreeId = url.searchParams.get('worktree') ?? ''
    const paneKey = url.searchParams.get('pane') ?? ''
    const fits = [worktreeId, paneKey].every((id) => id !== '' && id.length <= MAX_ID_CHARS)
    return url.hostname === 'agent' && fits
      ? { kind: 'agent', worktreeId, paneKey, isChat: chatPaneKeySessionId(paneKey) !== null }
      : { kind: 'refused' }
  }
  // A name or password in the address is a way to disguise where it goes.
  const isWeb = url.protocol === 'https:' || url.protocol === 'http:'
  return isWeb && !url.username && !url.password
    ? { kind: 'external', url: url.href }
    : { kind: 'refused' }
}
