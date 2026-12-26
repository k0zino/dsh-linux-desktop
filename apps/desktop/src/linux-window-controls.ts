/** Reserves Electron's Linux Window Controls Overlay geometry in the document chrome. */

interface WindowControlsOverlayLike {
  readonly visible: boolean
  getTitlebarAreaRect(): { readonly x: number; readonly width: number }
  addEventListener(type: 'geometrychange', listener: () => void): void
  removeEventListener(type: 'geometrychange', listener: () => void): void
}

/**
 * Publish the titlebar area left and right by the native overlay controls as
 * CSS custom properties so the integrated caption leaves them uncovered.
 * @returns Nothing; listens for geometry changes until the document unloads.
 */
export function syncLinuxWindowControlsOverlay(): void {
  const overlay = (navigator as Navigator & { readonly windowControlsOverlay?: WindowControlsOverlayLike }).windowControlsOverlay
  if (overlay === undefined) return
  const apply = (): void => {
    const root = document.documentElement as HTMLElement | null
    if (root === null) return
    const rect = overlay.getTitlebarAreaRect()
    const left = overlay.visible ? Math.max(0, rect.x) : 0
    const right = overlay.visible ? Math.max(0, window.innerWidth - rect.x - rect.width) : 0
    root.style.setProperty('--dsh-windows-controls-left', `${left}px`)
    root.style.setProperty('--dsh-windows-controls-right', `${right}px`)
  }
  const install = (): void => {
    apply()
    overlay.addEventListener('geometrychange', apply)
    window.addEventListener('resize', apply)
    window.addEventListener('pagehide', () => {
      overlay.removeEventListener('geometrychange', apply)
      window.removeEventListener('resize', apply)
    }, { once: true })
  }
  if ((document.documentElement as HTMLElement | null) !== null) install()
  else window.addEventListener('DOMContentLoaded', install, { once: true })
}
