# Agent Note: Linux 桌面顶栏

Status: implemented

[English](2026-10-29-linux-desktop-caption.md) | 中文

## Problem

Linux 主窗口沿用原生 GTK 边框时，应用上方会多出一条采用 GTK3 样式控件和直角的独立标题栏。Electron 43/44 新增了 Linux Window Controls Overlay 支持，可在无边框窗口内按桌面按钮布局绘制跟随系统主题的控件；此前本应用的 Linux 实现使用了手绘 HTML 按钮。此前只有 Windows 具备这套共享的顶栏结构。

## Decision

在包括 KDE Plasma 在内的所有 Linux 桌面上，Linux 主窗口和欢迎窗口默认采用无边框窗口，顶栏高度与 Windows 相同，为 40 DIP，并使用 Electron 的 Linux Window Controls Overlay（WCO）。`preload-caption.ts` 发布共享的 `data-windows-titlebar` 标记和 `--dsh-windows-titlebar-height`；布局、侧栏、全屏面板、设置、主题、dockkit 和 app-cast 通过 `--dsh-windows-content-radius`、`--dsh-windows-sidebar-width` 和 `--dsh-windows-menu-start` 读取它。Electron 43+ 为 WCO 遵循桌面的按钮顺序、可见性和左右布局；Electron 44 使用 Freedesktop 符号图标，在 KDE Plasma 上采用 Breeze 样式，其他桌面采用 Adwaita。preload 将实测的覆盖按钮左右占位发布为 `--dsh-windows-controls-left` 和 `--dsh-windows-controls-right`，使顶栏菜单和侧栏开关避开左侧按钮，并根据应用调色板同步覆盖层颜色。在 KDE Plasma 上，将 `desktop/settings.json` 的 `linuxNativeFrame` 设为 `true` 可改用 Plasma 原生的服务端标题栏、窗口按钮和描边，并让关闭请求走原生退出流程、跳过一体化顶栏（默认 `false`）。macOS 保留其内嵌红绿灯按钮。

无边框 Linux 窗口没有原生菜单栏，因此 `preload-menu.ts` 在工作区发布 `[data-shell-overlay]` 后挂载“应用”和“编辑”入口，并在 Windows 和 Linux 上都调用 `DESKTOP_IPC.windowsMenu`。主进程校验发送方、frame、菜单名和锚点坐标。Linux 的编辑命令使用原生复制角色，以及直接选择终端内容的终端菜单（复制、粘贴、全选），不发送模拟按键；其他命令独立于自定义快捷键发送编辑按键。全屏状态转发包含 Linux，`update-overlay.ts` 在非全屏时让更新视图从 40 DIP 顶栏下方开始。Windows 和 Linux 都会测量应用调色板以同步覆盖层颜色；Linux preload 还会预留 WCO 按钮区域，并跟踪最大化和全屏状态以控制暗色描边。

## Alternatives considered

保留原生 GTK 边框可以保留菜单栏且无需改动布局，但会保留 GTK3 标题栏外观和直角，并且无法把内容放到控件旁边。只发布 Linux 专用标记会复制全部顶栏规则，并让每个客户端包为同一种呈现感知两个平台。Windows 使用自定义 HTML 控件会取代桌面自身的按钮、键盘行为和主题图标，而原生覆盖层能保留这些行为。此前的 Linux 修复通过移除 `frame: false` 强制使用 KWin 服务端装饰，结果产生了一条用户不接受的独立 KDE 标题栏；手绘 HTML 控件同样无法跟随 GNOME 的按钮可见性设置或 KDE 的 Breeze 样式。在新增自定义窗口控件或强制服务端装饰之前，先检查 Electron 的 Linux WCO。

## Consequences

Linux 窗口为无边框。40 DIP 高的顶栏承载窗口拖拽、共享顶栏 CSS 和 Desktop 拥有的菜单；按 Alt 不会唤出原生菜单行。Electron 的 WCO 按桌面按钮布局和主题呈现窗口控件；在 KDE Plasma 上，`linuxNativeFrame` 设置仍作为可选项用于完整的服务端标题栏。全屏时隐藏窗口控件。普通 Web 文档不会获得该标记并保留自身侧轨；macOS 呈现不变。

## Testing

`apps/desktop/tests/main-startup.spec.ts` 覆盖各平台窗口选项、全屏与最大化转发、顶栏调色板消息、菜单发送方校验和 Linux 终端命令。`linux-window-controls.client.spec.ts`、`preload-windows.client.spec.ts` 和 `update-overlay.spec.ts` 覆盖 WCO 几何避让、共享顶栏标记与调色板发布以及顶栏避让。客户端布局、侧栏、全屏面板、设置、主题、dockkit 和 app-cast 套件覆盖共享标记及其避让变量。在 KDE Wayland 上的人工验证确认了一体化顶栏、Breeze WCO 按钮以及没有独立标题栏。
