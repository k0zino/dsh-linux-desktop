// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { LINUX_NATIVE_FRAME_ARGUMENT } from '../src/linux-desktop.ts'

const electron = vi.hoisted(() => ({ exposeInMainWorld: vi.fn() }))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
}))

function installOverlay(): { listeners: Set<() => void> } {
  const listeners = new Set<() => void>()
  Object.defineProperty(navigator, 'windowControlsOverlay', {
    configurable: true,
    value: {
      visible: true,
      getTitlebarAreaRect: () => ({ x: 0, width: 528 }),
      addEventListener: (_type: string, listener: () => void) => { listeners.add(listener) },
      removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener) },
    },
  })
  return { listeners }
}

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
  document.documentElement.removeAttribute('data-linux-native-frame')
  document.documentElement.style.removeProperty('--dsh-windows-controls-left')
  document.documentElement.style.removeProperty('--dsh-windows-controls-right')
  Reflect.deleteProperty(navigator, 'windowControlsOverlay')
  electron.exposeInMainWorld.mockClear()
})

async function loadWelcome(args: string[]): Promise<void> {
  vi.stubGlobal('process', { ...process, platform: 'linux', argv: ['electron', '--dsh-welcome-locale=en', ...args] })
  vi.resetModules()
  await import('../src/preload-welcome.ts')
}

it('mounts no DOM controls in a KDE-native welcome frame', async () => {
  await loadWelcome([LINUX_NATIVE_FRAME_ARGUMENT])
  expect(document.documentElement.hasAttribute('data-linux-native-frame')).toBe(true)
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-left')).toBe('')
  expect(electron.exposeInMainWorld).toHaveBeenCalledWith('dshWelcome', expect.any(Object))
})

it('reserves WCO controls in the frameless welcome frame', async () => {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(600)
  const overlay = installOverlay()
  await loadWelcome([])
  expect(document.documentElement.hasAttribute('data-linux-native-frame')).toBe(false)
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-left')).toBe('0px')
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-right')).toBe('72px')
  expect(overlay.listeners.size).toBe(1)
  expect(electron.exposeInMainWorld).toHaveBeenCalledWith('dshWelcome', expect.any(Object))
})
