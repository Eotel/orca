import { wakeAgentPanesOfLostSessions } from './wake-agents-of-lost-sessions'

export function registerLostSessionWakeIpcBridge(unsubs: (() => void)[]): void {
  const stop = window.api.pty.onWriteUnavailable?.(({ id, connectionLost }) => {
    if (connectionLost) {
      wakeAgentPanesOfLostSessions(new Set([id]))
    }
  })
  if (stop) {
    unsubs.push(stop)
  }
}
