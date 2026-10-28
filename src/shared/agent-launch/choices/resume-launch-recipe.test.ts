import { describe, expect, it } from 'vitest'
import { resolveResumeLaunchRecipe } from './resume-launch-recipe'
import type { AgentLaunchProfileSettings } from './tui-agent-launch-defaults'

const session = { key: 'session_id', id: 'abc' } as const

describe('resolveResumeLaunchRecipe with Settings defaults for an unrecorded launch', () => {
  const defaults = (settings: AgentLaunchProfileSettings) => ({
    settings,
    platform: 'darwin' as const
  })

  it('resumes with the configured Arguments, permission and env', () => {
    const recipe = resolveResumeLaunchRecipe(
      undefined,
      'claude',
      session,
      null,
      defaults({
        agentDefaultArgs: { claude: '--verbose' },
        agentDefaultEnv: { claude: { CLAUDE_DEFAULT_ONLY: '1' } },
        agentPermissionDefault: 'full-access'
      })
    )
    expect(recipe.agentArgs).toContain('--verbose')
    expect(recipe.agentArgs).toContain('--dangerously-skip-permissions')
    expect(recipe.agentEnv.CLAUDE_DEFAULT_ONLY).toBe('1')
  })

  it('keeps a reported bypass when Settings ask for permission', () => {
    const recipe = resolveResumeLaunchRecipe(
      undefined,
      'claude',
      { ...session, permissionMode: 'bypassPermissions' },
      null,
      defaults({
        agentDefaultArgs: { claude: '--verbose' },
        agentDefaultEnv: { claude: { CLAUDE_DEFAULT_ONLY: '1' } },
        agentPermissionDefault: 'ask'
      })
    )
    expect(recipe.agentArgs).toContain('--verbose')
    expect(recipe.agentArgs).toContain('--dangerously-skip-permissions')
    expect(recipe.agentEnv.CLAUDE_DEFAULT_ONLY).toBe('1')
  })

  it('takes connection variables only from the settings of the host that runs the agent', () => {
    const settings: AgentLaunchProfileSettings = {
      agentDefaultEnv: { claude: { HTTPS_PROXY: 'http://client:8080', CLAUDE_DEFAULT_ONLY: '1' } }
    }
    const envFor = (hostSettings: AgentLaunchProfileSettings | null) =>
      resolveResumeLaunchRecipe(undefined, 'claude', session, hostSettings, defaults(settings))
        .agentEnv
    expect(envFor(settings)).toMatchObject({
      HTTPS_PROXY: 'http://client:8080',
      CLAUDE_DEFAULT_ONLY: '1'
    })
    expect(envFor(null)).not.toHaveProperty('HTTPS_PROXY')
    expect(envFor(null)).toHaveProperty('CLAUDE_DEFAULT_ONLY', '1')
  })

  it('still replays a recorded launch unchanged', () => {
    expect(
      resolveResumeLaunchRecipe(
        { agentArgs: '--model opus', agentEnv: { RECORDED: '1' } },
        'claude',
        session,
        null,
        defaults({
          agentDefaultArgs: { claude: '--verbose' },
          agentPermissionDefault: 'full-access'
        })
      )
    ).toEqual({ agentArgs: '--model opus', agentEnv: { RECORDED: '1' } })
  })
})
