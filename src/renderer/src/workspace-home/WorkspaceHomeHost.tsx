import React, { useEffect, useRef, useState } from 'react'
import { ORCA_BROWSER_GUEST_WEB_PREFERENCES_ATTRIBUTE } from '#shared/browser/guest-lifecycle/browser-guest-web-preferences'
import {
  WORKSPACE_HOME_BLANK,
  WORKSPACE_HOME_PARTITION
} from '#shared/private-build/workspace-home'
import { cn } from '@/lib/class-names'
import { workspaceHomeAvailable } from './workspace-home-view'

/**
 * The Workspace screen. Main fills the guest and answers its links; this only gives it a place. It stays mounted once
 * opened, because a `<webview>` that leaves the page is destroyed and would lose what was open in it.
 */
export function WorkspaceHomeHost({ active }: { active: boolean }): React.JSX.Element | null {
  const guestRef = useRef<HTMLElement | null>(null)
  // Mounted on first show, not before: a guest that starts loading while hidden stays blank.
  const [opened, setOpened] = useState(active)
  if (active && !opened) {
    setOpened(true)
  }
  useEffect(() => {
    if (active) {
      guestRef.current?.focus()
    }
  }, [active])
  if (!opened || !workspaceHomeAvailable()) {
    return null
  }
  return (
    <div
      data-workspace-home=""
      inert={!active}
      className={cn('absolute inset-0 flex', !active && 'invisible')}
    >
      <webview
        ref={guestRef}
        partition={WORKSPACE_HOME_PARTITION}
        webpreferences={ORCA_BROWSER_GUEST_WEB_PREFERENCES_ATTRIBUTE}
        src={WORKSPACE_HOME_BLANK}
        title="Workspace"
        className="flex min-h-0 w-full flex-1 border-0 bg-background"
      />
    </div>
  )
}
