import { ipcRenderer } from 'electron'
import { DESKTOP_IPC } from './ipc.ts'
import { WINDOWS_TITLEBAR_HEIGHT } from './windows-layout.ts'
/** Workspace caption layout and menus for Windows and Linux. */
import { LINUX_NATIVE_FRAME_ARGUMENT } from './linux-desktop.ts'
import { syncLinuxWindowControlsOverlay } from './linux-window-controls.ts'
import { syncWindowsAppearance } from './preload-windows.ts'
import { installCaptionMenu } from './preload-menu.ts'

/** Share the workspace menu and caption geometry while keeping native overlay colors on Windows. */
export function installWorkspaceCaption(): void {
  if (process.platform !== 'win32' && process.platform !== 'linux') return
  if (process.platform === 'linux' && process.argv.includes(LINUX_NATIVE_FRAME_ARGUMENT)) return
  if (process.platform === 'linux') {
    const syncMaximized = (_event: Electron.IpcRendererEvent, maximized: boolean): void => {
      const root = document.documentElement as HTMLElement | null
      if (root === null) return
      if (maximized) root.dataset.windowsMaximized = ''
      else delete root.dataset.windowsMaximized
    }
    ipcRenderer.on(DESKTOP_IPC.linuxMaximized, syncMaximized)
    window.addEventListener('pagehide', () => { ipcRenderer.off(DESKTOP_IPC.linuxMaximized, syncMaximized) }, { once: true })
  }
  const mark = (): void => {
    const root = document.documentElement
    root.dataset.windowsTitlebar = ''
    root.style.setProperty('--dsh-windows-titlebar-height', `${WINDOWS_TITLEBAR_HEIGHT}px`)
  }
  // The root can be absent before the HTML parser creates it.
  if ((document.documentElement as HTMLElement | null) !== null) mark()
  const install = (): void => {
    mark()
    const menu = installCaptionMenu()
    const language = new MutationObserver(() => { menu.update() })
    language.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    window.addEventListener('pagehide', () => {
      language.disconnect()
      menu.dispose()
    }, { once: true })
    if (process.platform === 'linux') syncLinuxWindowControlsOverlay()
    syncWindowsAppearance()
  }
  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', install, { once: true })
  else install()
}
