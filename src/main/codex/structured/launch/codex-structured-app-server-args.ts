import { withCodexPluginDefaults } from '../../../../shared/agent-launch/startup/codex-plugin-defaults'
import { codexOrcaHooksOffArgs } from './codex-structured-orca-hooks-off'

export function codexStructuredAppServerArgs(
  codexHome: string,
  userArgs: readonly string[],
  recordedLaunchArgs: readonly string[] | undefined
): string[] {
  return [
    ...codexOrcaHooksOffArgs(codexHome),
    ...withCodexPluginDefaults(userArgs, recordedLaunchArgs),
    'app-server'
  ]
}
