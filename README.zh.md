# dsh-linux-desktop

[English](README.md) | 中文

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 桌面版的 **Linux x86_64** 社区构建。本仓库在上游 Linux AppImage 打包的基础上，提供 **deb、rpm 和 pacman** 安装包、桌面集成及带签名的 APT 源。

## 安装

在 [Releases](https://github.com/k0zino/dsh-linux-desktop/releases) 或本地构建产物中选择对应格式：

| 格式 | 适用发行版 | 安装命令 |
| --- | --- | --- |
| `.deb` | Debian / Ubuntu / Deepin 等 | `sudo apt install ./deepseek-harness-*-linux-amd64.deb` |
| `.rpm` | Fedora / RHEL / openSUSE 等 | `sudo dnf install ./deepseek-harness-*-linux-x86_64.rpm` |
| `.pacman` | Arch / Manjaro / CachyOS 等 | `sudo pacman -U deepseek-harness-*-linux-x64.pacman` |
| `.AppImage` | 通用，免安装 | `chmod +x deepseek-harness-*.AppImage && ./deepseek-harness-*.AppImage` |

安装后应用名为 **DeepSeek Harness**，桌面环境中可直接从启动器打开（含完整的多尺寸图标）。

### APT 源（Debian / Ubuntu，自动更新）

滚动 `apt` GitHub Release 同时托管一个带签名的 APT 仓库。添加一次后，后续 Linux 构建可以通过 `apt upgrade` 升级：

```bash
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://github.com/k0zino/dsh-linux-desktop/releases/download/apt/dsh-archive-keyring.gpg -o /etc/apt/keyrings/dsh-archive-keyring.gpg
echo 'deb [arch=amd64 signed-by=/etc/apt/keyrings/dsh-archive-keyring.gpg] https://github.com/k0zino/dsh-linux-desktop/releases/download/apt ./' | sudo tee /etc/apt/sources.list.d/dsh-linux-desktop.list
sudo apt update
sudo apt install deepseek-harness
```

仓库当前提供 `amd64` 包，并跟随所有已发布的 Linux 版本，包括预发布版。添加源后第一次 `apt upgrade` 会把已有的本地 `.deb` 安装切换到带修订号的仓库版本。Linux 构建没有应用内更新 feed，Debian/Ubuntu 用户请使用 APT 更新。

## 从源码构建

环境要求：

- Linux x86_64、Node `^24.22.3 || >=26.13.1` 和 [package.json](package.json) 指定版本的 pnpm
- 打 `.rpm` 需要 `rpmbuild`。Arch 系发行版自带 `rpm-tools`;Debian 系为 `rpm` 包；没有 root 权限时可以解包发行版仓库的 `rpm`/`librpm*`/`debugedit` 等到用户目录，再通过 `PATH` / `LD_LIBRARY_PATH` / `RPM_CONFIGDIR` 指向它
- 打 `.pacman` 需要 `bsdtar`(Debian 系为 `libarchive-tools` 包，同样可以解包到用户目录）
- 打 `.deb` 需要系统的 `dpkg`；其余打包工具由 electron-builder 内置，无需系统安装
- 本机构网受限时，Electron 可用 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`;Node/Python 运行时与 Python wheel 偶发拉取失败时，可按 `scripts/primary-runtime/lock.json` 的 sha256 预先下载到 `apps/desktop/.desktop-build/downloads/<sha256>` 复用

步骤：

```bash
git clone https://github.com/k0zino/dsh-linux-desktop.git
cd dsh-linux-desktop
pnpm install

if [ ! -e apps/desktop/.env.linux ]; then
  echo 'DSH_DESKTOP_APP_ID=com.deepseek.harness' > apps/desktop/.env.linux
fi

pnpm --dir apps/desktop run package:linux:x64
```

要构建四种社区安装包，请勿设置 `DSH_PACKAGING_PRESET`，并在 `.env.linux` 中只配置应用 ID 和可选的 npm 镜像 `DSH_DESKTOP_NPM_REGISTRY`。配置更新参数或选择预设会启用[上游 AppImage 打包流程](apps/desktop/packaging/README.zh.md#choose-a-build)。传入 `--unsigned` 则构建上游本地测试用的 AppImage。

社区安装包输出到 `apps/desktop/.desktop-build/targets/linux-x64/artifacts/`。在该目录运行 `linux-unpacked/deepseek-harness` 即可免安装试用。打包流程会检查成品运行时，包括图片处理和 Office 文档转换。

## 相对上游的改动

1. **打包**：`--build-version auto` 根据本地已有的四种格式安装包确定社区构建序号。社区构建不生成更新源发布记录。
2. **运行时检查**：冒烟测试会清空 `NODE_PATH`，避免从构建工作区加载模块。Linux 构建路径含有非 ASCII 字符时，成品检查使用解包应用的临时副本。
3. **桌面集成**：多尺寸图标和 `.desktop` 条目将运行中的窗口与启动器关联。X11 下还会设置窗口图标。
4. **顶栏**：Linux 窗口使用 40 DIP 的 Window Controls Overlay 顶栏，提供跟随系统主题的窗口按钮和本地化的“应用”“编辑”菜单；在 KDE Plasma 上，可在 `desktop/settings.json` 中将 `linuxNativeFrame` 设为 `true`，改用 Plasma 原生服务端标题栏。

## 已知限制

- 社区打包仅支持 `linux-x64`。
- 社区构建不做代码签名，不含应用内更新源。Debian/Ubuntu 用户可订阅 APT 源；其他格式需手动更新。
- 仅测试于 glibc 发行版；musl(Alpine 等）未覆盖。

## 协议

与上游一致：[MIT](LICENSE)。上游项目版权归 DeepSeek AI 所有。
