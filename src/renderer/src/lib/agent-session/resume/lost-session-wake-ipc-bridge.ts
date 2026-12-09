import { createBackgroundSleepingAgentWakeDispatcher } from './wake-sleeping-agents-in-background'
import { wakeAgentPanesOfLostSessions } from './wake-agents-of-lost-sessions'

function registerLostSessionWakeIpcBridge(unsubs: (() => void)[]): void {
  const stop = window.api.pty.onWriteUnavailable?.(({ id, connectionLost }) => {
    if (connectionLost) {
      wakeAgentPanesOfLostSessions(new Set([id]))
    }
  })
  if (stop) {
    unsubs.push(stop)
  }
}

export function createBackgroundWakeDispatcherWithLostSessionWake(
  unsubs: (() => void)[]
): ReturnType<typeof createBackgroundSleepingAgentWakeDispatcher> {
  const dispatcher = createBackgroundSleepingAgentWakeDispatcher()
  unsubs.push(dispatcher.dispose)
  registerLostSessionWakeIpcBridge(unsubs)
  return dispatcher
}
