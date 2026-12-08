import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)

async function setStartup(mode) {
  const script = await readFile(new URL('./windows.ps1', import.meta.url), 'utf8')
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const { stdout } = await exec(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
    windowsHide: true,
    timeout: 15000,
    env: { ...process.env, DSH_AUTOSTART_MODE: mode, DSH_AUTOSTART_EXE: process.execPath },
  })
  const state = JSON.parse(stdout)
  if (state.error === 'admin-required') throw new Error('Reopen DeepSeek Harness as administrator to enable launch at login.')
  if (state.enabled !== (mode === 'on')) throw new Error(`Could not turn Windows launch at login ${mode}.`)
}

export async function bindStartup(ctx, set) {
  const root = ctx.root.fiber
  const running = root.state
  let enabled = false
  ctx.effect(() => () => {
    // Live unload (disable, uninstall, or reload) relinquishes the startup entry.
    // During app shutdown Cordis unloads the root first; leave the entry for next login.
    if (enabled && root.state === running) return set('off')
  })
  await set('on')
  enabled = true
}

export function apply(ctx) {
  if (process.platform !== 'win32' || !process.versions.electron
    || !/^deepseek[ _-]*harness\.exe$/i.test(basename(process.execPath))) return
  return bindStartup(ctx, setStartup)
}
