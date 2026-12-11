/**
 * Local fork hook: suppress the Browser tab's shortcut and right-sidebar guide
 * entry when the Desktop profile is viewed from an ordinary Web browser (which
 * has no Electron `<webview>` bridge). Saved tabs and delegated links still render.
 */

import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { DesktopBrowserBridge } from '../types.ts'

/**
 * Report whether the current document runs inside the Electron Desktop carrier
 * with an active v1 Browser bridge.
 * @returns `true` when Electron's Desktop Browser bridge is present.
 */
export function hasDesktopBrowserBridge(): boolean {
  const carrier = (globalThis as typeof globalThis & {
    dshDesktop?: { readonly protocolVersion: number; readonly browser?: DesktopBrowserBridge }
  }).dshDesktop
  return carrier?.protocolVersion === 1 && carrier.browser !== undefined
}

/**
 * Clear the Browser tab's guide entries on non-Desktop Web carriers while
 * preserving the registration for saved tabs and delegated chat links.
 * @param definition - Tab definition to register with `sidebarRightTabs`.
 * @returns Unchanged definition on Desktop, or a copy with `guide: []` on Web.
 */
export function filterBrowserTabDefinition(definition: SidebarRightTabDefinition): SidebarRightTabDefinition {
  if (hasDesktopBrowserBridge()) return definition
  return { ...definition, guide: [] }
}
