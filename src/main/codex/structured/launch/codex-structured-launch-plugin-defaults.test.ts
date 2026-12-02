import { describe, expect, it } from 'vitest'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { createCodexStructuredLaunchResolver } from '../../../runtime/agent-session/launch/structured-agent-launch-composition.test-support'

const optIn = 'plugins.codex-security@openai-curated-remote.enabled=true'

async function appServerArgs(launchArgs?: string[]): Promise<string[]> {
  const record: AgentSessionRecord = {
    ...agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: 'chat-1' })),
    provider: 'codex',
    providerHandleChain: [],
    accountHome: { variable: 'CODEX_HOME', path: '/home/user/.codex' },
    ...(launchArgs ? { launchArgs } : {})
  }
  const resolve = createCodexStructuredLaunchResolver({
    store: { getRecord: () => record, pinLaunchDirectory: async () => record },
    resolveLaunchArgs: () => ['-c', 'model_reasoning_effort=high'],
    resolveCommand: () => ({ command: '/usr/local/bin/codex', prefixArgs: [] })
  })
  const launch = await resolve({
    identity: {
      sessionId: record.sessionId,
      workspaceId: record.location.workspaceId,
      hostId: 'local',
      agent: 'codex',
      providerHandle: null
    }
  })
  return launch.args
}

describe('Codex chat plugin defaults', () => {
  it('starts the app-server with the optional plugins off, ahead of the user arguments', async () => {
    const args = await appServerArgs()
    expect(args).toContain('plugins.codex-security@openai-curated-remote.enabled=false')
    expect(args).toContain('plugins.data-analytics@openai-curated-remote.enabled=false')
    expect(args.indexOf('plugins._default.enabled=true')).toBeLessThan(
      args.indexOf('model_reasoning_effort=high')
    )
    expect(args).not.toContain(optIn)
  })

  it('turns a plugin the chat recorded back on after the user arguments', async () => {
    const args = await appServerArgs(['-c', optIn])
    expect(args.lastIndexOf(optIn)).toBeGreaterThan(args.indexOf('model_reasoning_effort=high'))
    expect(args.at(-1)).toBe('app-server')
  })
})
