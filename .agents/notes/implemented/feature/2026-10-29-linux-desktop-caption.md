# Agent Note: The Linux desktop caption row

Status: implemented

English | [中文](2026-10-29-linux-desktop-caption.zh.md)

## Problem

A native GTK frame kept a separate titlebar above the application with GTK3-styled controls and square corners. Electron 44 made frameless Linux windows practical for a caption row drawn inside the application. Previously only Windows had that shared caption structure.

## Decision

On KDE Plasma the Linux main and welcome windows keep Plasma's native server-side title bar, window controls, and outline, and close requests use the native quit path. On other Linux desktops the main window is frameless (`frame: false`, `autoHideMenuBar: true`) and uses the same 40-DIP caption as Windows; `preload-caption.ts` publishes the shared `data-windows-titlebar` marker and `--dsh-windows-titlebar-height`, which layout, sidebar, fullscreen panels, settings, theme, dockkit, and app-cast read through `--dsh-windows-content-radius`, `--dsh-windows-sidebar-width`, and `--dsh-windows-menu-start`. macOS keeps its inset traffic lights.

On Linux, `linux-caption.ts` mounts shadow-DOM minimize, maximize, and close controls, and `DESKTOP_IPC.linuxCaption` forwards their actions to the main process; `linuxMaximized` publishes the window state back to the renderer. Windows keeps native overlay controls whose colors `preload-windows.ts` measures and sends over `DESKTOP_IPC.windowsAppearance`.

Because a frameless Linux window has no native menu bar, `preload-menu.ts` mounts the Application and Edit entries after the workspace publishes `[data-shell-overlay]` and invokes `DESKTOP_IPC.windowsMenu` for both Windows and Linux. The main process validates sender, frame, menu name, and anchor coordinates. Linux editing commands use a native copy role and a terminal menu (Copy, Paste, Select All) that selects terminal contents without sending synthetic keys; other commands send editing keys independently of custom shortcuts. The fullscreen relay includes Linux, and `update-overlay.ts` starts update views below the 40-DIP caption except in fullscreen.

## Alternatives considered

Keeping the native GTK frame preserves the menu bar and needs no layout changes, but keeps GTK3 titlebar chrome and square corners and cannot place content beside the controls. A Linux-only marker would duplicate every caption rule and make each client package know two platforms for one presentation. Custom HTML controls on Windows would replace the desktop's own buttons, keyboard behavior, and theme icons, which the native overlay preserves.

## Consequences

The Linux window is frameless, so its outline follows the desktop environment's client-side decoration support while the preload draws the window controls. The 40-DIP caption row carries window dragging, shared caption CSS, and Desktop-owned menus, while Alt reveals no native menu row. Window controls hide in fullscreen. Ordinary Web documents receive no marker and keep their own rail; macOS presentation is unchanged.

## Testing

`apps/desktop/tests/main-startup.spec.ts` covers per-platform window options, fullscreen and maximize relays, caption palette messages, menu sender validation, and Linux terminal commands. `linux-caption.client.spec.ts`, `preload-windows.client.spec.ts`, and `update-overlay.spec.ts` cover the Linux controls, shared caption marker and palette publishing, and caption clearance. Client layout, sidebar, fullscreen-panel, settings, theme, dockkit, and app-cast suites cover the shared marker and its clearance variables. Manual verification on GNOME Wayland confirmed the rounded frameless window and application-drawn controls.
