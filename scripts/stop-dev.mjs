import { execFileSync } from 'node:child_process'
import { isAbsolute, relative, resolve } from 'node:path'

const windows = process.platform === 'win32'
const worker = resolve(import.meta.dirname, '../apps/worker/node_modules/wrangler/bin/wrangler.js')
const watcher = resolve(import.meta.dirname, '../packages/core/node_modules/tsdown/dist/run.mjs')

// pnpm's launchers pass absolute paths, sometimes through .bin/../.
export function isProjectDevCommand(command) {
  const match = /^(?:"[^"]*[/\\]node\.exe"|(?:\S+[/\\])?node(?:\.exe)?)\s+"?([^"]+?\.[cm]?js)"?\s+(.+)$/i.exec(command)
  if (!match || !isAbsolute(match[1])) return false
  const [, entry, args] = match
  if (relative(worker, entry) === '') return args === 'dev' || args === 'dev --port 8787'
  return relative(watcher, entry) === '' && args === '--watch --no-clean'
}

function processes() {
  if (windows) {
    const command = [
      "$ErrorActionPreference = 'Stop'",
      '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
      'ConvertTo-Json -Compress -InputObject @(Get-CimInstance Win32_Process -Filter "Name = \'node.exe\'" | Select-Object ProcessId, CommandLine)',
    ].join('\n')
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true })
    return JSON.parse(output).map(p => [p.ProcessId, p.CommandLine])
  }

  const output = execFileSync('ps', ['-axww', '-o', 'pid=,args='], { encoding: 'utf8' })
  return Array.from(output.matchAll(/^\s*(\d+)\s+(.+)$/gm), ([, pid, command]) => [Number(pid), command])
}

if (import.meta.main) {
  // Stopping just the listener makes Wrangler respawn workerd on the same port.
  const pids = processes().filter(([, command]) => isProjectDevCommand(command)).map(([pid]) => pid)
  if (windows && pids.length) {
    execFileSync('taskkill.exe', ['/T', '/F', ...pids.flatMap(pid => ['/PID', String(pid)])], { windowsHide: true })
  } else {
    for (const pid of pids) process.kill(pid, 'SIGTERM')
  }
}
