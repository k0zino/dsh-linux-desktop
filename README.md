# dsh-linux-desktop

English | [中文](README.zh.md)

A community build of the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) desktop app for **Linux x86_64**. This repository extends upstream’s Linux AppImage packaging with **deb, rpm and pacman** packages, desktop integration and a signed APT repository.

## Installation

Pick a format from the [Releases](https://github.com/k0zino/dsh-linux-desktop/releases) page or a local build:

| Format | Distributions | Install command |
| --- | --- | --- |
| `.deb` | Debian / Ubuntu / Deepin etc. | `sudo apt install ./deepseek-harness-*-linux-amd64.deb` |
| `.rpm` | Fedora / RHEL / openSUSE etc. | `sudo dnf install ./deepseek-harness-*-linux-x86_64.rpm` |
| `.pacman` | Arch / Manjaro / CachyOS etc. | `sudo pacman -U deepseek-harness-*-linux-x64.pacman` |
| `.AppImage` | Universal, no install | `chmod +x deepseek-harness-*.AppImage && ./deepseek-harness-*.AppImage` |

Once installed the app is named **DeepSeek Harness** and can be launched from the desktop environment's launcher (with a full multi-size icon set).

### APT repository (Debian / Ubuntu, automatic updates)

The rolling `apt` GitHub Release also serves a signed APT repository. Add it once to receive later Linux builds through `apt upgrade`:

```bash
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://github.com/k0zino/dsh-linux-desktop/releases/download/apt/dsh-archive-keyring.gpg -o /etc/apt/keyrings/dsh-archive-keyring.gpg
echo 'deb [arch=amd64 signed-by=/etc/apt/keyrings/dsh-archive-keyring.gpg] https://github.com/k0zino/dsh-linux-desktop/releases/download/apt ./' | sudo tee /etc/apt/sources.list.d/dsh-linux-desktop.list
sudo apt update
sudo apt install deepseek-harness
```

The repository currently carries `amd64` packages and follows every published Linux release, including prereleases. The first `apt upgrade` after adding the repository also switches an existing local `.deb` installation to the repository's revisioned package. Linux builds have no in-app update feed, so Debian/Ubuntu users should update with `apt`.

## Build from source

Requirements:

- Linux x86_64, Node `^24.22.3 || >=26.13.1` and the pnpm version pinned in [package.json](package.json)
- Building `.rpm` requires `rpmbuild`. Arch distributions ship `rpm-tools`; on Debian-based systems the package is `rpm`. Without root access you can unpack the distribution's `rpm`/`librpm*`/`debugedit` packages into a user directory and point `PATH` / `LD_LIBRARY_PATH` / `RPM_CONFIGDIR` at it
- Building `.pacman` requires `bsdtar` (the `libarchive-tools` package on Debian-based systems, likewise unpackable into a user directory)
- Building `.deb` requires the system `dpkg`; every other packaging tool is bundled with electron-builder and needs no system install
- On a restricted network, Electron can use `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`; when the Node/Python runtime or Python wheel downloads fail intermittently, pre-download them by their sha256 from `scripts/primary-runtime/lock.json` into `apps/desktop/.desktop-build/downloads/<sha256>` for reuse

Steps:

```bash
git clone https://github.com/k0zino/dsh-linux-desktop.git
cd dsh-linux-desktop
pnpm install

if [ ! -e apps/desktop/.env.linux ]; then
  echo 'DSH_DESKTOP_APP_ID=com.deepseek.harness' > apps/desktop/.env.linux
fi

pnpm --dir apps/desktop run package:linux:x64
```

For the four community formats, leave `DSH_PACKAGING_PRESET` unset and keep only the app ID and optional `DSH_DESKTOP_NPM_REGISTRY` in `.env.linux`. Update settings or a preset select the [upstream AppImage workflow](apps/desktop/packaging/README.md#choose-a-build). `--unsigned` builds the upstream local AppImage.

Community packages land in `apps/desktop/.desktop-build/targets/linux-x64/artifacts/`. Run `linux-unpacked/deepseek-harness` there to try the application without installing it. Packaging checks the assembled runtime, including image processing and Office conversion.

## Changes relative to upstream

1. **Packaging**: `--build-version auto` numbers community builds from existing local artifacts in all four formats. Community builds write no updater release record.
2. **Runtime checks**: smoke tests clear `NODE_PATH` to avoid loading modules from the build workspace. For non-ASCII build paths on Linux, the packaged check uses a temporary copy of the unpacked application.
3. **Desktop integration**: multi-size icons and the `.desktop` entry associate running windows with the launcher. X11 also uses a window icon.
4. **Title bar**: Linux windows use a 40-DIP Window Controls Overlay caption with system-themed controls and localized Application and Edit menus; on KDE Plasma, set `linuxNativeFrame` to `true` in `desktop/settings.json` to use Plasma's native server-side title bar instead.

## Known limitations

- The community packaging target is `linux-x64` only.
- Community builds have no code signing or in-app update feed. Debian/Ubuntu users can subscribe to the APT repository; other formats need manual updates.
- Tested only on glibc distributions; musl (Alpine etc.) is not covered.

## License

Same as upstream: [MIT](LICENSE). The upstream project is copyrighted by DeepSeek AI.
