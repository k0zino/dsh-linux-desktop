/** Linux desktop-environment detection for window decoration ownership. */

/** Preload argument given only when the desktop environment owns the Linux window frame. */
export const LINUX_NATIVE_FRAME_ARGUMENT = '--dsh-linux-native-frame'

/**
 * KDE Plasma decorates Linux windows server-side with the active Plasma style, so its
 * window controls remain native instead of copying them into the application caption.
 * @param environment - Process environment naming the current desktop session.
 * @returns Whether Linux windows leave their frame and window controls to the desktop environment.
 */
export function usesNativeLinuxFrame(environment: NodeJS.ProcessEnv = process.env): boolean {
  if (environment.KDE_FULL_SESSION === 'true') return true
  const desktop = [environment.XDG_CURRENT_DESKTOP, environment.XDG_SESSION_DESKTOP, environment.DESKTOP_SESSION]
    .filter((value): value is string => typeof value === 'string' && value !== '')
    .join(':')
    .toLowerCase()
  return /(?:^|[^a-z])(?:kde|plasma)(?:[^a-z]|$)/u.test(desktop)
}
