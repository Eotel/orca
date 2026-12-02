import { describe, expect, it } from 'vitest'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { AtRestCommandCatalog } from './at-rest-command-catalog'

const optIn = ['-c', 'plugins.codex-security@openai-curated-remote.enabled=true']

describe('at-rest command catalog', () => {
  it('scans a chat with plugin opt-ins apart from a default chat in the same folder', async () => {
    const scanned: (readonly string[] | undefined)[] = []
    const catalog = new AtRestCommandCatalog({
      accepts: () => true,
      scan: async (record) => {
        scanned.push(record.launchArgs)
        return {
          commands: record.launchArgs ? [{ name: 'security-scan', kind: 'skill' }] : [],
          fromAgent: true
        }
      },
      resolveWorkspacePath: async () => process.cwd(),
      label: 'codex'
    })
    const plain = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: 'plain' }))
    const optedIn = {
      ...agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: 'opted-in' })),
      launchArgs: optIn
    }
    try {
      expect(await catalog.settled(plain, 5_000)).toEqual([])
      expect(await catalog.settled(optedIn, 5_000)).toEqual([
        { name: 'security-scan', kind: 'skill' }
      ])
      expect(scanned).toEqual([undefined, optIn])
    } finally {
      catalog.dispose()
    }
  })
})
