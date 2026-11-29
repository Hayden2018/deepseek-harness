/** Local fork hook: configure Windows AppUserModelId and window icons on Electron startup. */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, nativeImage, type BrowserWindow } from 'electron'

/**
 * Set the Windows taskbar identity (`AppUserModelId`) and attach the application
 * icon to every created `BrowserWindow` (including welcome and auth windows).
 * No-op on non-Windows platforms.
 */
export async function installWindowsDesktopIdentity(): Promise<void> {
  if (process.platform !== 'win32') return
  const development = !app.isPackaged
  const manifest: unknown = JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8'))
  const appId = development
    ? 'com.deepseek.harness.development'
    : typeof manifest === 'object' && manifest !== null && 'dshDesktopAppId' in manifest
      ? manifest.dshDesktopAppId
      : undefined
  if (typeof appId !== 'string' || appId.trim() === '') {
    throw new Error('desktop identity: application manifest requires dshDesktopAppId')
  }
  const applicationIconPath = development
    ? join(app.getAppPath(), 'resources', 'icon-windows.png')
    : join(process.resourcesPath, 'icon.png')
  const applicationIcon = nativeImage.createFromPath(applicationIconPath)
  if (applicationIcon.isEmpty()) {
    throw new Error(`desktop identity: cannot load application icon at ${applicationIconPath}`)
  }
  app.setAppUserModelId(appId)
  // Welcome and authentication windows do not use the workspace window factory.
  const applyWindowIcon = (_event: Electron.Event, window: BrowserWindow): void => { window.setIcon(applicationIcon) }
  app.on('browser-window-created', applyWindowIcon)
  app.once('will-quit', () => { app.off('browser-window-created', applyWindowIcon) })
}
