import type {
  AgentProviderSessionMetadata,
  SleepingAgentLaunchConfig
} from '../../agent-session/lifecycle/agent-session-resume'
import type { TuiAgent } from '../catalog/tui-agent'
import { YOLO_TUI_AGENT_ARGS } from '../permissions/tui-agent-permissions'
import { resolveStartupShell, type AgentStartupShell } from '../startup/tui-agent-startup-shell'
import {
  resolveTuiAgentLaunchEnv,
  resolveTuiAgentLaunchRawArgs,
  type AgentLaunchProfileSettings
} from './tui-agent-launch-defaults'

const CLAUDE_BYPASS_ARGS = YOLO_TUI_AGENT_ARGS.claude ?? ''

type ConfiguredAgentEnv = Pick<AgentLaunchProfileSettings, 'agentDefaultEnv'> | null | undefined

// Any case, as on Windows: the agent's host is not always this one, and POSIX tools ignore other spellings.
const CONNECTION_ENV_NAME =
  /_PROXY$|^(?:NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|REQUESTS_CA_BUNDLE)$/i

function configuredConnectionEnv(
  agent: TuiAgent,
  settings: ConfiguredAgentEnv
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(settings?.agentDefaultEnv?.[agent] ?? {}).filter(([name]) =>
      CONNECTION_ENV_NAME.test(name)
    )
  )
}

/** Where an unrecorded launch resumes with the Settings Arguments, permission and env. */
export type UnrecordedResumeDefaults = {
  settings: AgentLaunchProfileSettings | null | undefined
  platform: NodeJS.Platform | null | undefined
  shell?: AgentStartupShell
}

/**
 * Replay the recorded recipe; without one, the `unrecordedDefaults` when given. Connection variables
 * always come from `settings`, so a paired server never gets this client's proxy and CA paths.
 * Without either, no settings Arguments, only a reported bypass (#29898).
 * Of the settings env only connection variables pass: any other name could widen permissions or move the session store.
 */
export function resolveResumeLaunchRecipe(
  launchConfig: SleepingAgentLaunchConfig | undefined,
  agent: TuiAgent,
  providerSession: AgentProviderSessionMetadata | null | undefined,
  settings: ConfiguredAgentEnv,
  unrecordedDefaults?: UnrecordedResumeDefaults
): SleepingAgentLaunchConfig {
  if (!launchConfig) {
    // Why Claude only: its hooks are the ones that report a root agent's permission mode.
    const bypass = agent === 'claude' && providerSession?.permissionMode === 'bypassPermissions'
    if (unrecordedDefaults) {
      const { platform, shell } = unrecordedDefaults
      const defaultEnv = resolveTuiAgentLaunchEnv(agent, unrecordedDefaults.settings, platform)
      return {
        agentArgs: resolveTuiAgentLaunchRawArgs(
          agent,
          unrecordedDefaults.settings,
          bypass ? 'full-access' : undefined,
          resolveStartupShell(platform, shell)
        ),
        agentEnv: {
          ...Object.fromEntries(
            Object.entries(defaultEnv).filter(([name]) => !CONNECTION_ENV_NAME.test(name))
          ),
          ...configuredConnectionEnv(agent, settings)
        }
      }
    }
    return {
      agentArgs: bypass ? CLAUDE_BYPASS_ARGS : '',
      agentEnv: configuredConnectionEnv(agent, settings)
    }
  }
  return {
    agentArgs: launchConfig.agentArgs,
    agentEnv: launchConfig.agentEnv,
    ...(launchConfig.agentCommand ? { agentCommand: launchConfig.agentCommand } : {}),
    ...(launchConfig.ompResumeFilePath
      ? { ompResumeFilePath: launchConfig.ompResumeFilePath }
      : {}),
    ...(launchConfig.forkParentSessionId
      ? { forkParentSessionId: launchConfig.forkParentSessionId }
      : {})
  }
}
