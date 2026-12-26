// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { DESKTOP_IPC } from '../src/ipc.ts'
import { LINUX_NATIVE_FRAME_ARGUMENT } from '../src/linux-desktop.ts'
import { installWorkspaceCaption } from '../src/preload-caption.ts'

const send = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ ipcRenderer: { send, on: vi.fn(), off: vi.fn() } }))

function stubPalette(): void {
  const context = {
    fillStyle: '', clearRect: vi.fn(), fillRect: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(context.fillStyle === 'black'
      ? [0, 0, 0, 255] : context.fillStyle.startsWith('oklch') ? [27, 27, 28, 255] : [255, 255, 255, 255]) }),
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  vi.spyOn(globalThis, 'getComputedStyle').mockImplementation(() => ({
    backgroundColor: document.body.hasAttribute('data-ds-dark-theme') ? 'oklch(0.2 0 0)' : 'hsl(0 0% 100%)',
    color: 'black',
  }) as CSSStyleDeclaration)
}

function installOverlay(rect = { x: 0, width: 828 }): { listeners: Set<() => void> } {
  const listeners = new Set<() => void>()
  Object.defineProperty(navigator, 'windowControlsOverlay', {
    configurable: true,
    value: {
      visible: true,
      getTitlebarAreaRect: () => rect,
      addEventListener: (_type: string, listener: () => void) => { listeners.add(listener) },
      removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener) },
    },
  })
  return { listeners }
}

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  document.documentElement.removeAttribute('data-windows-titlebar')
  document.documentElement.style.removeProperty('--dsh-windows-titlebar-height')
  document.documentElement.style.removeProperty('--dsh-windows-controls-left')
  document.documentElement.style.removeProperty('--dsh-windows-controls-right')
  document.documentElement.lang = 'en'
  document.body.removeAttribute('data-ds-dark-theme')
  Reflect.deleteProperty(navigator, 'windowControlsOverlay')
  vi.restoreAllMocks()
  send.mockClear()
  document.body.replaceChildren()
})

it.each(['darwin'] as const)('does not install Windows controls on %s', (platform) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  installWorkspaceCaption()
  expect(document.documentElement.hasAttribute('data-windows-titlebar')).toBe(false)
  expect(send).not.toHaveBeenCalled()
})

it('leaves the workspace caption to the KDE native frame', () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
  process.argv.push(LINUX_NATIVE_FRAME_ARGUMENT)
  try {
    installWorkspaceCaption()
  } finally {
    process.argv.pop()
  }
  expect(document.documentElement.hasAttribute('data-windows-titlebar')).toBe(false)
  expect(document.querySelector('[data-windows-menu]')).toBeNull()
  expect(send).not.toHaveBeenCalled()
})

it('shares the workspace menu and WCO reservations on Linux', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('linux')
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(900)
  const overlay = installOverlay()
  stubPalette()
  const seat = document.createElement('div')
  seat.dataset.shellOverlay = ''
  document.body.append(seat)
  document.documentElement.lang = 'en'
  installWorkspaceCaption()
  const labels = (): string[] => Array.from(document.querySelector('[data-windows-menu]')!.shadowRoot!.querySelectorAll('button'), button => button.textContent)
  expect(labels()).toEqual(['Application', 'Edit'])
  expect(document.documentElement.hasAttribute('data-windows-titlebar')).toBe(true)
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-left')).toBe('0px')
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-controls-right')).toBe('72px')
  expect(send).toHaveBeenLastCalledWith(DESKTOP_IPC.windowsAppearance, 'rgba(255, 255, 255, 1)', 'rgba(0, 0, 0, 1)')
  document.documentElement.lang = 'zh-CN'
  await vi.waitFor(() => { expect(labels()).toEqual(['应用', '编辑']) })
  window.dispatchEvent(new Event('pagehide'))
  expect(document.querySelector('[data-windows-menu]')).toBeNull()
  expect(overlay.listeners.size).toBe(0)
})

it('keeps the native theme overlay colors before the shell palette tokens load', () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
  vi.spyOn(globalThis, 'getComputedStyle').mockImplementation(() => ({
    backgroundColor: 'rgba(0, 0, 0, 0)',
    color: 'rgb(15, 17, 21)',
  }) as CSSStyleDeclaration)
  installWorkspaceCaption()
  expect(document.documentElement.hasAttribute('data-windows-titlebar')).toBe(true)
  expect(send).not.toHaveBeenCalled()
})

it('synchronizes live language and palette changes and stops observing a closed document', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
  stubPalette()
  document.documentElement.lang = 'en'
  installWorkspaceCaption()
  expect(send).not.toHaveBeenCalled()
  expect(document.documentElement.hasAttribute('data-windows-titlebar')).toBe(true)
  window.dispatchEvent(new Event('DOMContentLoaded'))
  expect(document.documentElement.style.getPropertyValue('--dsh-windows-titlebar-height')).toBe('40px')
  expect(send).toHaveBeenLastCalledWith(DESKTOP_IPC.windowsAppearance, 'rgba(255, 255, 255, 1)', 'rgba(0, 0, 0, 1)')
  send.mockClear()
  document.documentElement.lang = 'zh-CN'
  await Promise.resolve()
  expect(send).not.toHaveBeenCalled()
  document.body.setAttribute('data-ds-dark-theme', '')
  await vi.waitFor(() => { expect(send).toHaveBeenLastCalledWith(DESKTOP_IPC.windowsAppearance, 'rgba(27, 27, 28, 1)', 'rgba(0, 0, 0, 1)') })
  window.dispatchEvent(new Event('pagehide'))
  send.mockClear()
  document.documentElement.lang = 'en'
  await new Promise<void>((resolve) => { queueMicrotask(resolve) })
  expect(send).not.toHaveBeenCalled()
})
