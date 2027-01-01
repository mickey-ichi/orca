import { WORKSPACE_HOME_VIEW } from '#shared/private-build/workspace-home'
import type { TopLevelView } from '#shared/ui-chrome/ui-chrome-types'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'

/** Only the main desktop window has it: a browser client has no guest, and other windows show one project. */
export function workspaceHomeAvailable(): boolean {
  return isMainWindow() && !isWebClientLocation()
}

/** The app always opens on Workspace, whatever was open when it quit. */
export function startupView(saved: TopLevelView): TopLevelView {
  if (workspaceHomeAvailable()) {
    return WORKSPACE_HOME_VIEW
  }
  return saved === WORKSPACE_HOME_VIEW ? 'terminal' : saved
}
