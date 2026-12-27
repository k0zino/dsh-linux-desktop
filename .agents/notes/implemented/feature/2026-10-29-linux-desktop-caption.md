# Agent Note: The Linux desktop caption row

Status: implemented

English | [中文](2026-10-29-linux-desktop-caption.zh.md)

## Problem

A native GTK frame kept a separate titlebar above the application with GTK3-styled controls and square corners. Electron 43/44 added Linux Window Controls Overlay support that draws system-themed controls inside a frameless window while following the desktop button layout; earlier Linux work in this app had hand-drawn HTML controls instead. Previously only Windows had that shared caption structure.

## Decision

Linux main and welcome windows default to a frameless window with the same 40-DIP caption as Windows on every Linux desktop, including KDE Plasma, using Electron's Linux Window Controls Overlay (WCO). `preload-caption.ts` publishes the shared `data-windows-titlebar` marker and `--dsh-windows-titlebar-height`, which layout, sidebar, fullscreen panels, settings, theme, dockkit, and app-cast read through `--dsh-windows-content-radius`, `--dsh-windows-sidebar-width`, and `--dsh-windows-menu-start`. Electron 43+ honors the desktop button order, visibility, and leading/trailing placement for WCO; Electron 44 uses Freedesktop symbolic icons with Breeze styling on KDE Plasma and Adwaita otherwise. The preload exposes the overlay's measured left/right button insets as `--dsh-windows-controls-left` and `--dsh-windows-controls-right`, so the caption menu and sidebar toggle clear leading controls, and syncs the overlay colors from the application palette. On KDE Plasma, setting `linuxNativeFrame` to `true` in `desktop/settings.json` switches to Plasma's native server-side title bar, window controls, and outline instead, lets close requests use the native quit path, and skips the integrated caption (default `false`). macOS keeps its inset traffic lights.

Because a frameless Linux window has no native menu bar, `preload-menu.ts` mounts the Application and Edit entries after the workspace publishes `[data-shell-overlay]` and invokes `DESKTOP_IPC.windowsMenu` for both Windows and Linux. The main process validates sender, frame, menu name, and anchor coordinates. Linux editing commands use a native copy role and a terminal menu (Copy, Paste, Select All) that selects terminal contents without sending synthetic keys; other commands send editing keys independently of custom shortcuts. The fullscreen relay includes Linux, and `update-overlay.ts` starts update views below the 40-DIP caption except in fullscreen. Windows and Linux both measure the application palette for overlay colors; the Linux preload also reserves the WCO button area and tracks maximize/fullscreen for the dark edge.

## Alternatives considered

Keeping the native GTK frame preserves the menu bar and needs no layout changes, but keeps GTK3 titlebar chrome and square corners and cannot place content beside the controls. A Linux-only marker would duplicate every caption rule and make each client package know two platforms for one presentation. Custom HTML controls on Windows would replace the desktop's own buttons, keyboard behavior, and theme icons, which the native overlay preserves. An earlier Linux fix forced KWin server-side decorations by dropping `frame: false`; it produced an independent KDE titlebar that users rejected. Hand-drawn HTML controls likewise did not follow GNOME's button visibility or KDE's Breeze styling. Check Electron Linux WCO before adding custom window controls or forcing server-side decorations.

## Consequences

The Linux window is frameless. The 40-DIP caption row carries window dragging, shared caption CSS, and Desktop-owned menus, while Alt reveals no native menu row. Electron's WCO renders the window controls following the desktop button layout and theme; on KDE Plasma the `linuxNativeFrame` setting remains opt-in for the full server-side titlebar. Window controls hide in fullscreen. Ordinary Web documents receive no marker and keep their own rail; macOS presentation is unchanged.

## Testing

`apps/desktop/tests/main-startup.spec.ts` covers per-platform window options, fullscreen and maximize relays, caption palette messages, menu sender validation, and Linux terminal commands. `linux-window-controls.client.spec.ts`, `preload-windows.client.spec.ts`, and `update-overlay.spec.ts` cover the WCO geometry reservation, shared caption marker and palette publishing, and caption clearance. Client layout, sidebar, fullscreen-panel, settings, theme, dockkit, and app-cast suites cover the shared marker and its clearance variables. Manual verification on KDE Wayland confirmed the integrated caption with Breeze WCO buttons and no separate titlebar.
