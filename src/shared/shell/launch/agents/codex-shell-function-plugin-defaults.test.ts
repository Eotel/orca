import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { codexPluginDefaultArgs } from '../../../agent-launch/startup/codex-plugin-defaults'
import { getPosixCodexShellLaunchPreflight } from './codex-shell-function'

const bin = mkdtempSync(join(tmpdir(), 'orca-codex-plugin-defaults-'))
writeFileSync(join(bin, 'codex'), '#!/bin/sh\n[ "$1" = --help ] && exit 0\nprintf \'%s\\n\' "$@"\n')
chmodSync(join(bin, 'codex'), 0o755)
afterAll(() => rmSync(bin, { recursive: true, force: true }))

function argvOf(typed: string): string[] {
  const script = `${getPosixCodexShellLaunchPreflight()}\ncodex ${typed}`
  return execFileSync('bash', ['-c', script], {
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: bin },
    encoding: 'utf8'
  })
    .trim()
    .split('\n')
}

describe.skipIf(process.platform === 'win32')('Orca codex shell function plugin defaults', () => {
  it('starts Codex with the optional plugins off before the typed args', () => {
    expect(argvOf('resume --last')).toEqual([...codexPluginDefaultArgs(), 'resume', '--last'])
  })

  it('lets a typed opt-in come after the defaults so it wins', () => {
    const optIn = '-c plugins.codex-security@openai-curated-remote.enabled=true'
    expect(argvOf(optIn).slice(-2)).toEqual(optIn.split(' '))
  })

  it('leaves shared-server subcommands to the server they join', () => {
    expect(argvOf('agents')).toEqual(['agents'])
  })
})
