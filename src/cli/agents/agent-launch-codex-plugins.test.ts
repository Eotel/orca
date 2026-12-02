import { describe, expect, it } from 'vitest'
import { COMMAND_SPECS } from '../specs'
import { parseArgs, validateCommandAndFlags } from '../arguments/args'
import { readCliAgentLaunch } from './agent-launch-request'

function flagsOf(argv: string[]) {
  const parsed = parseArgs(
    argv,
    COMMAND_SPECS.map((spec) => spec.path),
    COMMAND_SPECS
  )
  validateCommandAndFlags(COMMAND_SPECS, parsed)
  return parsed.flags
}

const read = (argv: string[], agent: 'codex' | 'claude' = 'codex') =>
  readCliAgentLaunch(flagsOf(['agent', 'launch', '--agent', agent, ...argv]), agent, {
    createsWorktree: false
  })

describe('orca agent launch --codex-plugin', () => {
  it('reads each repeated plugin once', () => {
    expect(
      read([
        '--codex-plugin',
        'codex-security',
        '--codex-plugin',
        'data-analytics',
        '--codex-plugin',
        'codex-security'
      ]).codexPlugins
    ).toEqual(['codex-security', 'data-analytics'])
  })

  it('refuses an unknown plugin and another agent', () => {
    expect(() => read(['--codex-plugin', 'cloudflare'])).toThrow(/must be one of/)
    expect(() => read(['--codex-plugin', 'codex-security'], 'claude')).toThrow(
      '--codex-plugin requires --agent codex'
    )
  })
})
