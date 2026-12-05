/** Materialize the complete production runtime before publishing Desktop resources. */

import { resolveMacOSSignatureCacheDirectory } from './macos-signature-cache-directory.mjs'
import { packagingStep } from './packaging-step.mjs'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import { desktopNodeEnvironment } from '../src/node-environment.ts'
import { createRuntimeProjectMetadata } from '../src/project-manager.ts'
import { DESKTOP_HOST_PROTOCOL_VERSION } from '../src/host-protocol.ts'
import { parseDesktopRelease, type DesktopRelease } from '../src/release.ts'
import {
  DESKTOP_HOST_PACKAGE,
  DESKTOP_HOST_RUNTIME_FILES,
  DESKTOP_PACKAGES_DIR,
  DESKTOP_PACKAGE_SET_FILE,
  readDesktopCorePackageSet,
  verifyDesktopCoreLockfile,
} from '../src/core-package-set.ts'
import { smokePrimaryRuntime } from './prepare-primary-runtime.ts'
import { smokePreparedRuntime } from './smoke-prepared-runtime.ts'
import { prepareRuntimeManifests } from './prepare-runtime-manifests.ts'
import { prepareRuntimePatches, verifyRuntimePatches } from './prepare-runtime-patches.ts'
import { writeDesktopRuntime, writeDesktopRuntimeAsync, verifyDesktopRuntime } from '../src/runtime-tree.ts'
import {
  resolveDesktopAppId,
  resolveMacOSSigningEnvironment,
  resolveNpmRegistry,
} from './desktop-release-environment.mjs'
import {
  signMacOSRuntime,
} from './macos-runtime.ts'
import { desktopTargetPlatform, resolveDesktopBuildTarget, resolveDesktopTargetBuildPaths } from './desktop-build-paths.mjs'
import { buildNativePackages, verifyNativePackages } from './native-package-builds.mjs'
import { desktopRuntimeFileExclusion } from './runtime-file-policy.ts'
import { verifyWindowsCuaHelper } from './verify-windows-cua-helper.ts'
import { selectOfficeEngine } from '../../../scripts/libreoffice-packages.mjs'

const APP_ROOT = resolve(import.meta.dirname, '..')
const BUILD_PATHS = resolveDesktopTargetBuildPaths()
const DSH_OUTPUT_ROOT = BUILD_PATHS.dsh
const BUILD_ROOT = mkdtempSync(join(tmpdir(), 'dsh-desktop-runtime-'))
const STORE_ROOT = BUILD_PATHS.pnpmStore
const RUNTIME_ROOT = BUILD_PATHS.runtime
const PNPM_BUILD_STATE = BUILD_PATHS.dshPnpm
const PACKAGE_SET_ROOT = BUILD_PATHS.packageSet
const TARGET_PLATFORM = desktopTargetPlatform(resolveDesktopBuildTarget()).platform
const NODE = join(BUILD_PATHS.electron, TARGET_PLATFORM === 'win32' ? 'electron.exe' : TARGET_PLATFORM === 'linux' ? 'electron' : 'Electron.app/Contents/MacOS/Electron')
const PNPM = join(RUNTIME_ROOT, 'primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')

function manifestVersion(path: string, subject: string): string {
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as { version?: unknown }
  if (typeof manifest.version !== 'string') throw new Error(`desktop runtime: ${subject} has no version`)
  return manifest.version
}

function desktopRelease(): DesktopRelease {
  const version = manifestVersion(join(APP_ROOT, 'package.json'), 'desktop package')
  const dshVersion = manifestVersion(resolve(APP_ROOT, '..', '..', 'package.json'), 'root dsh package')
  if (version !== dshVersion) {
    throw new Error(`desktop runtime: Electron ${version} must bind the same version of @deepseek-ai/dsh, found ${dshVersion}`)
  }
  const runtime = JSON.parse(readFileSync(join(RUNTIME_ROOT, 'versions.json'), 'utf8')) as Record<string, unknown>
  return parseDesktopRelease({
    schemaVersion: 1,
    version,
    hostProtocolVersion: DESKTOP_HOST_PROTOCOL_VERSION,
    nodeVersion: runtime.node,
    pnpmVersion: runtime.pnpm,
  })
}

function runPnpm(args: readonly string[]): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const [command, ...commandArgs] = args
    if (command === undefined) throw new Error('desktop runtime: pnpm command is required')
    const registry = resolveNpmRegistry(process.env)
    const config = join(PNPM_BUILD_STATE, 'config')
    const userConfig = join(config, 'npmrc')
    mkdirSync(config, { recursive: true })
    writeFileSync(userConfig, '')
    const child = spawn(NODE, [
      '--expose-internals',
      PNPM,
      `--config.registry=${registry}`,
      `--config.store-dir=${STORE_ROOT}`,
      '--config.verify-store-integrity=true',
      '--config.package-import-method=copy',
      '--config.enable-global-virtual-store=false',
      `--config.userconfig=${userConfig}`,
      command,
      ...commandArgs,
    ], {
      cwd: BUILD_ROOT,
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([name]) => (
          name !== 'NODE_OPTIONS' && name !== 'NODE_PATH' && !/^DSH_DESKTOP_/u.test(name) && !/^(?:npm|pnpm|corepack)_/iu.test(name)
        ))),
        NPM_CONFIG_REGISTRY: registry,
        NPM_CONFIG_STORE_DIR: STORE_ROOT,
        NPM_CONFIG_USERCONFIG: userConfig,
        ...desktopNodeEnvironment(NODE, join(RUNTIME_ROOT, 'bin'), {}),
        PATH: `${join(RUNTIME_ROOT, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
        XDG_CACHE_HOME: join(PNPM_BUILD_STATE, 'cache'),
        XDG_CONFIG_HOME: config,
        XDG_STATE_HOME: join(PNPM_BUILD_STATE, 'state'),
      },
      stdio: 'inherit',
    })
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0) resolvePromise()
      else reject(new Error(`desktop runtime: pnpm exited with ${String(code ?? signal)}`))
    })
  })
}

/**
 * Replace staged native Linux sharp binaries with the WASM backend; native sharp decode segfaults under Electron on Linux.
 * Removal is best-effort: pnpm may already have filtered the platform packages out of the staged tree.
 * @returns Resolves after the staged project resolves only @img/sharp-wasm32 for sharp.
 */
async function installSharpWasmBackend(): Promise<void> {
  const modules = join(BUILD_ROOT, 'node_modules')
  const sharpManifest = JSON.parse(readFileSync(join(modules, 'sharp', 'package.json'), 'utf8')) as { version?: unknown }
  if (typeof sharpManifest.version !== 'string') throw new Error('desktop runtime: staged sharp has no version')
  await stageSharpWasmPackage(modules, sharpManifest.version)
  // Native sharp appears as .pnpm entries (isolated layout) or same-named directories/links (hoisted
  // layout); remove every occurrence so materialization never sees them.
  const nativeEntry = /^@img\+sharp(?:-libvips)?-linux-x64@/u
  const nativeLink = /^sharp(?:-libvips)?-linux-x64$/u
  const removals: string[] = []
  const sweep = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (nativeEntry.test(entry.name) || nativeLink.test(entry.name)) {
        removals.push(path)
      } else if (entry.isDirectory() && !entry.isSymbolicLink()) {
        sweep(path)
      }
    }
  }
  sweep(modules)
  for (const path of removals) rmSync(path, { recursive: true, force: true })
  process.stdout.write(`desktop runtime: sharp WASM backend staged, removed ${String(removals.length)} native sharp entries\n`)
  if (!existsSync(join(modules, '@img', 'sharp-wasm32'))) throw new Error('desktop runtime: @img/sharp-wasm32 was not installed')
  for (const path of removals) {
    if (existsSync(path)) throw new Error(`desktop runtime: native sharp remnant ${path}`)
  }
}

/**
 * Stage @img/sharp-wasm32 in the pnpm layout directly; a second pnpm install does not reliably exit under Electron.
 * @param modules - Staged project node_modules directory.
 * @param version - sharp version whose matching WASM backend is staged.
 * @returns Resolves after the verified package is extracted and linked.
 */
async function stageSharpWasmPackage(modules: string, version: string): Promise<void> {
  await stageRegistryPackage(modules, '@img/sharp-wasm32', version, new Map(), modules)
}

/**
 * Stage a registry package and its transitive dependencies in the pnpm layout.
 * @param modules - Staged project node_modules directory.
 * @param name - Registry package name.
 * @param range - Exact version or a caret/tilde range to resolve against the packument.
 * @param staged - Names already staged with their extracted location; repeat requests only add the caller's link.
 * @param linkDir - Directory receiving the package link: the parent package's `.pnpm` entry for dependencies.
 * @returns Resolves after the package and its dependencies are extracted and linked.
 */
async function stageRegistryPackage(
  modules: string, name: string, range: string, staged: Map<string, string>, linkDir: string,
): Promise<void> {
  let destination = staged.get(name)
  if (destination === undefined) {
    const registry = resolveNpmRegistry(process.env)
    const metadata = await fetch(`${registry}/${encodeURIComponent(name)}`)
    if (!metadata.ok) throw new Error(`desktop runtime: ${name} metadata request failed with ${String(metadata.status)}`)
    const packument = JSON.parse(await metadata.text()) as {
      versions?: Record<string, { dist?: { tarball?: string; integrity?: string } }>
    }
    const version = selectRegistryVersion(Object.keys(packument.versions ?? {}), range)
    const entry = version === undefined ? undefined : packument.versions?.[version]
    const tarball = entry?.dist?.tarball
    const integrity = entry?.dist?.integrity
    if (version === undefined || tarball === undefined || integrity === undefined) throw new Error(`desktop runtime: ${name}@${range} is not published`)
    const archive = await fetch(tarball)
    if (!archive.ok) throw new Error(`desktop runtime: ${name}@${version} download failed with ${String(archive.status)}`)
    const bytes = Buffer.from(await archive.arrayBuffer())
    const algorithm = integrity.split('-', 1)[0]
    if (algorithm === undefined || `${algorithm}-${createHash(algorithm).update(bytes).digest('base64')}` !== integrity) {
      throw new Error(`desktop runtime: ${name}@${version} integrity mismatch`)
    }
    const temporary = mkdtempSync(join(tmpdir(), 'dsh-sharp-wasm-'))
    const pnpmEntry = join(modules, '.pnpm', `${name.replace('/', '+')}@${version}`)
    destination = join(pnpmEntry, 'node_modules', name)
    try {
      writeFileSync(join(temporary, 'package.tgz'), bytes)
      execFileSync('tar', ['-xzf', join(temporary, 'package.tgz'), '-C', temporary])
      rmSync(pnpmEntry, { recursive: true, force: true })
      mkdirSync(dirname(destination), { recursive: true })
      renameSync(join(temporary, 'package'), destination)
    } finally {
      rmSync(temporary, { recursive: true, force: true })
    }
    staged.set(name, destination)
    // The dereferencing materialization copies root links as real directories, so every staged package
    // also needs a root link; an existing pnpm-managed link keeps its locked version.
    const rootLink = join(modules, name)
    if (!existsSync(rootLink)) {
      mkdirSync(dirname(rootLink), { recursive: true })
      symlinkSync(relative(dirname(rootLink), destination), rootLink)
    }
    const manifest = JSON.parse(readFileSync(join(destination, 'package.json'), 'utf8')) as { dependencies?: Record<string, string> }
    for (const [dependency, dependencyRange] of Object.entries(manifest.dependencies ?? {})) {
      await stageRegistryPackage(modules, dependency, dependencyRange, staged, join(pnpmEntry, 'node_modules'))
    }
  }
  const link = join(linkDir, name)
  rmSync(link, { recursive: true, force: true })
  mkdirSync(dirname(link), { recursive: true })
  symlinkSync(relative(dirname(link), destination), link)
}

/**
 * Rewrite the LibreOfficeKit engine-presence probe for Electron's ASAR lstatSync, which answers null
 * instead of undefined for archive misses; the void 0 comparison misreads a packaged Linux tree as an
 * incomplete engine install instead of falling back to the WASM engine.
 */
function patchLibreOfficeAsarProbe(): void {
  const probe = 'lstatSync(join(directory, name), { throwIfNoEntry: false }) !== void 0'
  const files = [
    join(DSH_OUTPUT_ROOT, 'node_modules', '@deepseek-ai', 'libreoffice-kit', 'lib', 'index.js'),
    join(DSH_OUTPUT_ROOT, 'node_modules', '@deepseek-ai', 'dsh-office-kit', 'lib', 'index.js'),
    join(DSH_OUTPUT_ROOT, 'node_modules', '@deepseek-ai', 'dsh-office-kit', 'lib', 'types', 'locate.js'),
  ]
  let patched = 0
  for (const file of files) {
    if (!existsSync(file)) continue
    const source = readFileSync(file, 'utf8')
    if (!source.includes(probe)) continue
    writeFileSync(file, source.replaceAll(probe, 'Boolean(lstatSync(join(directory, name), { throwIfNoEntry: false }))'))
    patched++
  }
  if (patched === 0) throw new Error('desktop runtime: LibreOfficeKit engine probe not found')
}

/**
 * Pick the greatest published version satisfying an exact version or a caret/tilde range.
 * @param versions - Published version list from the packument.
 * @param range - Exact version or caret/tilde range.
 * @returns The selected version, or undefined when nothing satisfies the range.
 */
function selectRegistryVersion(versions: readonly string[], range: string): string | undefined {
  const parse = (version: string): number[] | undefined => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version)
    return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined
  }
  const compare = (left: number[], right: number[]): number => left[0]! - right[0]! || left[1]! - right[1]! || left[2]! - right[2]!
  if (versions.includes(range)) return range
  const base = parse(range.replace(/^[\^~]/u, ''))
  if (base === undefined || !/^[\^~]/u.test(range)) return undefined
  const upper = range.startsWith('~') ? [base[0]!, base[1]! + 1, 0] : base[0] === 0 ? [0, base[1]! + 1, 0] : [base[0]! + 1, 0, 0]
  return versions
    .map(version => ({ version, parsed: parse(version) }))
    .filter((candidate): candidate is { version: string; parsed: number[] } =>
      candidate.parsed !== undefined && compare(candidate.parsed, base) >= 0 && compare(candidate.parsed, upper) < 0)
    .sort((left, right) => compare(right.parsed, left.parsed))[0]?.version
}

async function main(): Promise<void> {
  try {
    console.log(`desktop runtime: pnpm store ${STORE_ROOT}`)
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:reset', async () => {
      rmSync(DSH_OUTPUT_ROOT, { recursive: true, force: true })
      rmSync(PNPM_BUILD_STATE, { recursive: true, force: true })
      mkdirSync(STORE_ROOT, { recursive: true })
    })
    const release = desktopRelease()
    const patches = await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:stage-packages', async () => {
      copyFileSync(join(PACKAGE_SET_ROOT, DESKTOP_PACKAGE_SET_FILE), join(BUILD_ROOT, DESKTOP_PACKAGE_SET_FILE))
      cpSync(join(PACKAGE_SET_ROOT, DESKTOP_PACKAGES_DIR), join(BUILD_ROOT, DESKTOP_PACKAGES_DIR), { recursive: true })
      createRuntimeProjectMetadata(BUILD_ROOT, release)
      return prepareRuntimePatches(BUILD_ROOT, resolve(APP_ROOT, '..', '..'))
    })
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:lockfile', () => runPnpm(['install', '--lockfile-only']))
    verifyRuntimePatches(BUILD_ROOT, patches)
    const lockfile = readFileSync(join(BUILD_ROOT, 'pnpm-lock.yaml'), 'utf8')
    console.log(`desktop runtime: lockfile sha256 ${createHash('sha256').update(lockfile).digest('hex')}`)
    verifyDesktopCoreLockfile(
      lockfile,
      readDesktopCorePackageSet(BUILD_ROOT, release.version),
    )
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:install', () => runPnpm(['install', '--prod', '--frozen-lockfile', '--trust-lockfile']))
    if (TARGET_PLATFORM === 'linux') {
      // Native sharp deterministically segfaults on decode under Electron on Linux; ship the WASM backend instead.
      await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:sharp-wasm', () => installSharpWasmBackend())
    }
    const packageSet = readDesktopCorePackageSet(BUILD_ROOT, release.version)
    const targetName = resolveDesktopBuildTarget()
    const target = desktopTargetPlatform(targetName)
    const modules = join(BUILD_ROOT, 'node_modules')
    const officeManifest = JSON.parse(readFileSync(join(modules, '@deepseek-ai/libreoffice-kit/package.json'), 'utf8'))
    const officeEngine = selectOfficeEngine(officeManifest, target)
    mkdirSync(DSH_OUTPUT_ROOT, { recursive: true })
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:materialize-modules', async () => {
      cpSync(modules, join(DSH_OUTPUT_ROOT, 'node_modules'), {
        recursive: true, dereference: true,
        filter: source => desktopRuntimeFileExclusion(relative(modules, source), target, officeEngine) === undefined,
      })
    })
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:libreoffice-asar-probe', async () => patchLibreOfficeAsarProbe())
    writeFileSync(join(DSH_OUTPUT_ROOT, 'package.json'), `${JSON.stringify({
      name: '@deepseek-ai/dsh-desktop-runtime', private: true, version: release.version, type: 'module',
      dependencies: Object.fromEntries(packageSet.packages.map(entry => [entry.name, entry.version])),
    }, undefined, 2)}\n`)
    for (const file of DESKTOP_HOST_RUNTIME_FILES) {
      if (!existsSync(join(DSH_OUTPUT_ROOT, 'node_modules', DESKTOP_HOST_PACKAGE, file))) {
        throw new Error(`desktop runtime: missing private Host file ${file}`)
      }
    }
    if (!existsSync(join(DSH_OUTPUT_ROOT, 'node_modules', '@deepseek-ai', `libreoffice-kit-${officeEngine}`, 'prebuilds.json'))) {
      throw new Error(`desktop runtime: missing required LibreOffice engine ${officeEngine}`)
    }
    if (target.platform === 'win32') verifyWindowsCuaHelper(DSH_OUTPUT_ROOT, target.arch)
    // Declared native addons are compiled and checked against their build records before macOS signing rewrites them;
    // the runtime descriptor seals the signed files.
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:native-packages', async () => {
      buildNativePackages(DSH_OUTPUT_ROOT, target.arch)
      verifyNativePackages(DSH_OUTPUT_ROOT, target)
    })
    if (process.platform === 'darwin' && process.env.DSH_DESKTOP_UNSIGNED !== '1') {
      const cacheDirectory = resolveMacOSSignatureCacheDirectory(process.env, BUILD_PATHS.root)
      await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'sign:dsh-native', () => signMacOSRuntime(DSH_OUTPUT_ROOT, resolveDesktopAppId(process.env), resolveMacOSSigningEnvironment(process.env), target.arch, cacheDirectory))
      await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'sign:primary-native', () => signMacOSRuntime(join(RUNTIME_ROOT, 'primary-runtime'), resolveDesktopAppId(process.env), resolveMacOSSigningEnvironment(process.env), target.arch, cacheDirectory, 'primary'))
    }
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:manifests', () => prepareRuntimeManifests(DSH_OUTPUT_ROOT))
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:primary-smoke', async () => smokePrimaryRuntime(join(RUNTIME_ROOT, 'primary-runtime')))
    await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:write-descriptor', async () => {
      const writeRuntime = target.platform === 'win32' ? writeDesktopRuntimeAsync : writeDesktopRuntime
      return writeRuntime(DSH_OUTPUT_ROOT, release, packageSet.packages.map(entry => entry.name), target)
    })
    const descriptor = await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:verify-before-smoke', () => verifyDesktopRuntime(DSH_OUTPUT_ROOT, release.version, target))
    if (!process.argv.includes('--defer-runtime-smoke')) {
      await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:smoke', () => smokePreparedRuntime(DSH_OUTPUT_ROOT, NODE, RUNTIME_ROOT, descriptor))
      await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:verify-after-smoke', () => verifyDesktopRuntime(DSH_OUTPUT_ROOT, release.version, target))
    }
  } catch (error) {
    if (process.env.DSH_DESKTOP_KEEP_FAILED_OUTPUT === undefined) rmSync(DSH_OUTPUT_ROOT, { recursive: true, force: true })
    throw error
  } finally {
    let cleaned = false
    const cleanup = (): void => {
      try { rmSync(BUILD_ROOT, { recursive: true, force: true }) }
      finally { rmSync(PNPM_BUILD_STATE, { recursive: true, force: true }) }
      cleaned = true
    }
    try { await packagingStep(process.env.DSH_DESKTOP_PACKAGING_RUN_DIR, 'runtime:cleanup', async () => cleanup()) }
    finally { if (!cleaned) cleanup() }
  }
}

await main()
