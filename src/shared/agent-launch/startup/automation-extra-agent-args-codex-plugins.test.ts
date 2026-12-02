import { describe, expect, it } from 'vitest'
import { mergeExtraAgentArgs, parseExtraAgentArgs } from './automation-extra-agent-args'

const optIn = '-c plugins.codex-security@openai-curated-remote.enabled=true'

describe('Codex plugin opt-ins in extra arguments', () => {
  it('appends an opt-in after the default arguments', () => {
    expect(
      mergeExtraAgentArgs({
        agent: 'codex',
        defaultArgs: '--search',
        extraAgentArgs: `${optIn} -c model_reasoning_effort=high`,
        shell: 'posix'
      })
    ).toEqual({
      ok: true,
      agentArgs:
        "'--search' '-c' 'plugins.codex-security@openai-curated-remote.enabled=true' '-c' 'model_reasoning_effort=high'"
    })
  })

  it.each([
    '-c plugins.cloudflare@openai-curated-remote.enabled=true',
    '-c plugins._default.enabled=false',
    '-c sandbox_mode=danger-full-access'
  ])('still refuses other config: %s', (extraAgentArgs) => {
    expect(parseExtraAgentArgs({ agent: 'codex', extraAgentArgs }).ok).toBe(false)
  })
})
