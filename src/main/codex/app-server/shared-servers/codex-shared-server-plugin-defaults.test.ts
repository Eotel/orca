import { describe, expect, it } from 'vitest'
import { codexSharedServerSpec } from './codex-shared-server-key'
import { codexPluginDefaultArgs } from '../../../../shared/agent-launch/startup/codex-plugin-defaults'

const VERSION = 'codex-cli 0.172.0'
const optIn = ['-c', 'plugins.codex-security@openai-curated-remote.enabled=true']

const spec = (cwd: string, args: string[]) =>
  codexSharedServerSpec(
    {
      command: '/usr/local/bin/codex',
      args: [...codexPluginDefaultArgs(), ...args, 'app-server'],
      cwd,
      env: { CODEX_HOME: '/home/a/.codex' }
    },
    [],
    VERSION
  )

describe('shared Codex server with plugin defaults', () => {
  it.each([[[]], [optIn]])('shares one server across folders for %j', async (args) => {
    const a = await spec('/repo/wt-a', args)
    const b = await spec('/repo/wt-b', args)
    expect(a.key).toBe(b.key)
    expect(a.launch.cwd).toBe('/home/a/.codex')
  })

  it('never puts an opted-in chat on a server started without the plugin', async () => {
    const plain = await spec('/repo/wt-a', [])
    const opted = await spec('/repo/wt-a', optIn)
    expect(opted.key).not.toBe(plain.key)
  })
})
