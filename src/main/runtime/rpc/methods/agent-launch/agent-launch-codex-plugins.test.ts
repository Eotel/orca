import { describe, expect, it } from 'vitest'
import { resolveAgentStartupPlanInputs } from '../../../../../shared/agent-launch/startup/agent-startup-plan-inputs'
import { codexPluginLaunchOptIns } from '../../../../../shared/agent-launch/startup/codex-plugin-defaults'
import type { AgentLaunchIntent } from '../../../../../shared/agent-launch/contracts/agent-launch-intent'
import { terminalLaunchInputs } from '../../../../agent-launch/agent-launch-surface-factories'

const optIn = 'plugins.codex-security@openai-curated-remote.enabled=true'
const intent: AgentLaunchIntent = {
  agent: 'codex',
  target: { kind: 'existing', worktree: 'repo::wt' },
  codexPlugins: ['codex-security']
}

describe('agent.launch --codex-plugin', () => {
  it('types the opt-in after the configured arguments of a terminal', () => {
    const { extraAgentArgs } = terminalLaunchInputs(intent)
    const inputs = resolveAgentStartupPlanInputs({
      agent: 'codex',
      settings: { agentDefaultArgs: { codex: '--search' } },
      platform: 'darwin',
      isRemote: false,
      shell: 'posix',
      ...(extraAgentArgs ? { extraAgentArgs } : {})
    })
    expect(inputs.agentArgs).toBe(`'--search' '-c' '${optIn}'`)
  })

  it('leaves other agents without the opt-in', () => {
    expect(codexPluginLaunchOptIns({ ...intent, agent: 'claude' })).toBeNull()
  })
})
