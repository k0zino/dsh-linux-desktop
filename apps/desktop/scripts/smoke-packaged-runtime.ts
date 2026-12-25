/** Validate the assembled application, including native Office conversion outside ASAR. */
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { desktopArtifactOutput, resolveDesktopBuildTarget, resolveDesktopTargetBuildPaths, unpackedDesktopPaths } from './desktop-build-paths.mjs'
import { readDesktopRuntime, verifyDesktopRuntime } from '../src/runtime-tree.ts'
import { verifyWindowsCode } from './windows-runtime-signature.mjs'
import { smokePreparedRuntime } from './smoke-prepared-runtime.ts'
import { resolveDesktopPackageTarget } from './package-target.ts'

const paths = resolveDesktopTargetBuildPaths()
const { values } = parseArgs({ options: { unsigned: { type: 'boolean', default: false }, 'skip-notarization': { type: 'boolean', default: false } }, allowPositionals: false })
const target = resolveDesktopBuildTarget()
const windows = target.startsWith('win-')
const artifacts = desktopArtifactOutput(paths, { unsigned: values.unsigned, skipNotarization: values['skip-notarization'] }).directory
const descriptor = await verifyDesktopRuntime(paths.dsh, readDesktopRuntime(paths.dsh).release.version,
  resolveDesktopPackageTarget(target))
// Electron can fail ASAR reads through non-ASCII paths on Linux, including symlinks to such paths.
let alias: string | undefined
if (target === 'linux-x64' && /[^\x00-\x7F]/u.test(artifacts)) alias = mkdtempSync(join(tmpdir(), 'dsh-smoke-copy-'))
try {
  const { executable, resources } = unpackedDesktopPaths(alias ?? artifacts, target)
  if (alias !== undefined) {
    cpSync(dirname(unpackedDesktopPaths(artifacts, target).executable), dirname(executable), { recursive: true })
  }
  if (windows && !values.unsigned) await verifyWindowsCode(dirname(executable))
  await smokePreparedRuntime(join(resources, 'app.asar', 'dsh'), executable, join(resources, 'runtime'), descriptor)
} finally {
  if (alias !== undefined) rmSync(alias, { recursive: true, force: true })
}
