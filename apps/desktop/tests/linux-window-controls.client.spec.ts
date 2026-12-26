// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { syncLinuxWindowControlsOverlay } from '../src/linux-window-controls.ts'

interface OverlayStub {
  readonly visible: boolean
  rect: { x: number; width: number }
  readonly listeners: Set<() => void>
  getTitlebarAreaRect(): { x: number; width: number }
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

function installOverlay(rect: { x: number; width: number }, visible = true): OverlayStub {
  const listeners = new Set<() => void>()
  const overlay: OverlayStub = {
    visible,
    rect,
    listeners,
    getTitlebarAreaRect() { return overlay.rect },
    addEventListener(type, listener) { if (type === 'geometrychange') listeners.add(listener) },
    removeEventListener(type, listener) { if (type === 'geometrychange') listeners.delete(listener) },
  }
  Object.defineProperty(navigator, 'windowControlsOverlay', { configurable: true, value: overlay })
  return overlay
}

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  Reflect.deleteProperty(navigator, 'windowControlsOverlay')
  document.documentElement.style.removeProperty('--dsh-windows-controls-left')
  document.documentElement.style.removeProperty('--dsh-windows-controls-right')
  vi.restoreAllMocks()
})

it('reserves leading and trailing overlay controls as window geometry changes', () => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 })
  const overlay = installOverlay({ x: 0, width: 828 })
  syncLinuxWindowControlsOverlay()
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-left')).toBe('0px')
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-right')).toBe('72px')
  overlay.rect = { x: 60, width: 768 }
  for (const listener of overlay.listeners) listener()
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-left')).toBe('60px')
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-right')).toBe('72px')
  window.dispatchEvent(new Event('pagehide'))
  expect(overlay.listeners.size).toBe(0)
})

it('does not reserve space while native controls are hidden', () => {
  installOverlay({ x: 0, width: 828 }, false)
  syncLinuxWindowControlsOverlay()
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-left')).toBe('0px')
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-right')).toBe('0px')
})
