import { useAppStore } from '@/store/index'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { getSleepingRecordTabId } from './sleeping-agent-wake-requests'
import { rememberSessionsLostWithTheirDaemon } from './sessions-lost-with-their-daemon'
import { wakeSleepingAgentsForWorktreeInBackground } from './wake-sleeping-agents-in-background'

/** Startup only: a session gone before Orca last exited was not lost with its daemon. */
export async function wakeAgentPanesLostSincePreviousExit(
  goneAtStartup: readonly string[],
  liveAtPreviousExit: ((ids: string[]) => Promise<string[]>) | undefined = window.api.pty
    .getSessionsLiveAtPreviousExit
): Promise<void> {
  if (goneAtStartup.length === 0 || !liveAtPreviousExit) {
    return
  }
  const lost = await liveAtPreviousExit([...goneAtStartup]).catch((): string[] => [])
  wakeAgentPanesOfLostSessions(new Set(lost))
}

export function wakeAgentPanesOfLostSessions(lostPtyIds: ReadonlySet<string>): void {
  if (lostPtyIds.size === 0) {
    return
  }
  rememberSessionsLostWithTheirDaemon(lostPtyIds)
  const { sleepingAgentSessionsByPaneKey, terminalLayoutsByTabId } = useAppStore.getState()
  for (const record of Object.values(sleepingAgentSessionsByPaneKey)) {
    const tabId = getSleepingRecordTabId(record)
    const leafId = parsePaneKey(record.paneKey)?.leafId
    if (!tabId || !leafId) {
      continue
    }
    const boundPtyId = terminalLayoutsByTabId[tabId]?.ptyIdsByLeafId?.[leafId]
    if (boundPtyId && lostPtyIds.has(boundPtyId)) {
      wakeSleepingAgentsForWorktreeInBackground(record.worktreeId, record.paneKey)
    }
  }
}
