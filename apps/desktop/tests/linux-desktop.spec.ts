import { expect, it } from 'vitest'
import { usesNativeLinuxFrame } from '../src/linux-desktop.ts'

it.each([
  [{ KDE_FULL_SESSION: 'true' }, true],
  [{ XDG_CURRENT_DESKTOP: 'KDE' }, true],
  [{ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME', XDG_SESSION_DESKTOP: 'gnome' }, false],
  [{ DESKTOP_SESSION: '/usr/share/wayland-sessions/plasma.desktop' }, true],
  [{ XDG_CURRENT_DESKTOP: 'GNOME', DESKTOP_SESSION: 'cinnamon' }, false],
  [{}, false],
] as const)('detects the KDE Plasma session from %j', (environment, expected) => {
  expect(usesNativeLinuxFrame(environment)).toBe(expected)
})
