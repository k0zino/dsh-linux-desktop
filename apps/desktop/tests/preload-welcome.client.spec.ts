// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { LINUX_NATIVE_FRAME_ARGUMENT } from '../src/linux-desktop.ts'

const electron = vi.hoisted(() => ({ exposeInMainWorld: vi.fn() }))
const linuxCaption = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
}))
vi.mock('../src/linux-caption.ts', () => ({ installLinuxCaption: linuxCaption }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
  document.documentElement.removeAttribute('data-linux-native-frame')
  electron.exposeInMainWorld.mockClear()
  linuxCaption.mockClear()
})

async function loadWelcome(args: string[]): Promise<void> {
  vi.stubGlobal('process', { ...process, platform: 'linux', argv: ['electron', '--dsh-welcome-locale=en', ...args] })
  vi.resetModules()
  await import('../src/preload-welcome.ts')
}

it('mounts no DOM controls in a KDE-native welcome frame', async () => {
  await loadWelcome([LINUX_NATIVE_FRAME_ARGUMENT])
  expect(linuxCaption).not.toHaveBeenCalled()
  expect(document.documentElement.hasAttribute('data-linux-native-frame')).toBe(true)
  expect(electron.exposeInMainWorld).toHaveBeenCalledWith('dshWelcome', expect.any(Object))
})

it('mounts DOM controls in the frameless welcome frame', async () => {
  await loadWelcome([])
  expect(linuxCaption).toHaveBeenCalledExactlyOnceWith('en')
  expect(document.documentElement.hasAttribute('data-linux-native-frame')).toBe(false)
})
