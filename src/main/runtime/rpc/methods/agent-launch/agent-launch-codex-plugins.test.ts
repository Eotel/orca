import { describe, expect, it, vi } from 'vitest'
import { refuse } from '../../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/operations/agent-session-create-capabilities'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { resolveAgentStartupPlanInputs } from '../../../../../shared/agent-launch/startup/agent-startup-plan-inputs'
import { codexPluginLaunchOptIns } from '../../../../../shared/agent-launch/startup/codex-plugin-defaults'
import type { AgentLaunchIntent } from '../../../../../shared/agent-launch/contracts/agent-launch-intent'
import type { StructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { setStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { structuredAgentRuntimeMetadata } from '../../../agent-session/installation/structured-agent-runtime-metadata'
import {
  structuredLaunchInputs,
  terminalLaunchInputs
} from '../../../../agent-launch/agent-launch-surface-factories'
import type { RpcContext } from '../../core'
import { agentLaunchSurfaceFactory } from './agent-launch-surfaces'

const optIn = 'plugins.codex-security@openai-curated-remote.enabled=true'
const intent: AgentLaunchIntent = {
  agent: 'codex',
  target: { kind: 'existing', worktree: 'repo::wt' },
  codexPlugins: ['codex-security']
}

describe('agent.launch --codex-plugin', () => {
  it.each([
    ['attach', []],
    ['create', [AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY]]
  ] as const)(
    'records the opt-in on the chat the host starts through %s',
    async (method, clientCapabilities) => {
      const record = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: 'chat-1' }))
      const stop = {
        ok: false as const,
        refusal: refuse(
          'agent_session_operation_invalid',
          { reason: 'requestMalformed' },
          'Test stops at chat creation.'
        )
      }
      const create = vi.fn<StructuredAgentSessionHost['create']>().mockResolvedValue(stop)
      const attach = vi.fn<StructuredAgentSessionHost['attach']>().mockResolvedValue(stop)
      const host = {
        create,
        attach,
        deps: {
          store: { getOperationRow: () => null },
          agents: {
            definition: (provider: string) =>
              structuredAgentRuntimeMetadata(provider)?.definition ?? null
          }
        }
      }
      const runtime = {
        requireStore: () => ({ getSettings: () => ({}) }),
        ensureStructuredAgentSessionHost: vi.fn(async () => {}),
        resolveStructuredAgentSessionCreateIntent: vi.fn(async ({ envelope, agent }) => ({
          envelope: { ...envelope, expectedRuntimeFence: null, payloadFingerprint: '' },
          provider: agent,
          agent,
          runtimeKind: 'native' as const,
          location: { ...record.location, workspaceId: 'repo::wt' },
          accountHome: { variable: 'CODEX_HOME', path: '/home/user/.codex' }
        })),
        publishStructuredAgentSessionTab: vi.fn(async () => {})
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the stub ends launch at host create.
      setStructuredAgentSessionHost(host as never)
      try {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: structured launch reads only these context fields.
        const surfaces = agentLaunchSurfaceFactory({
          runtime,
          clientCapabilities
        } as unknown as RpcContext)
        await expect(
          surfaces.createStructuredSession({
            worktreeId: 'repo::wt',
            agent: 'codex',
            withoutPrompt: true,
            ...structuredLaunchInputs(intent)
          })
        ).rejects.toThrow('Test stops at chat creation.')
        const started = method === 'create' ? create.mock.lastCall : attach.mock.lastCall
        expect(started?.[1].launchArgs).toEqual(['-c', optIn])
      } finally {
        setStructuredAgentSessionHost(null)
      }
    }
  )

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
