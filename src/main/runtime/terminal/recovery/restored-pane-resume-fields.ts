import type {
  MobileTerminalCommand,
  MobileTerminalResumeCommand
} from '../launch/mobile-terminal-startup'
import type { RestoredPaneTrigger } from './restored-pane-start'

export function restoredPaneResumeFields(
  startup: MobileTerminalCommand | MobileTerminalResumeCommand,
  trigger: RestoredPaneTrigger & { sessionId?: string }
) {
  if (!('resumeProviderSession' in startup)) {
    return {}
  }
  return {
    resumeProviderSession: startup.resumeProviderSession,
    resumeOrigin: 'saved' as const,
    spawnIntent:
      trigger.lostSessionId && trigger.lostSessionId === trigger.sessionId
        ? ('lost-session-restore' as const)
        : trigger.automatic
          ? ('automatic-restore' as const)
          : ('user-resume' as const)
  }
}
