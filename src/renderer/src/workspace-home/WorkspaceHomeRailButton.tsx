import React from 'react'
import { LayoutDashboard } from 'lucide-react'
import { WORKSPACE_HOME_VIEW } from '#shared/private-build/workspace-home'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem
} from '@/components/app-rail/AppRailButton'
import { navigateFromRail } from '@/components/app-rail/app-rail-navigation'

/** First on the rail. Not a rail destination, so it is never folded into More or hidden by Customize. */
export function WorkspaceHomeRailButton({ tabStop }: { tabStop: boolean }): React.JSX.Element {
  const active = useAppStoreKey('activeView', (view) => view === WORKSPACE_HOME_VIEW)
  return (
    <RailItem tooltip="Workspace">
      <AppRailButton
        itemId="workspaceHome"
        icon={
          <LayoutDashboard
            size={APP_RAIL_ICON_SIZE}
            strokeWidth={APP_RAIL_ICON_STROKE_WIDTH}
            aria-hidden
          />
        }
        label="Workspace"
        active={active}
        tabStop={tabStop}
        onClick={() => navigateFromRail(appStoreActions.openWorkspaceHome)}
      />
    </RailItem>
  )
}
