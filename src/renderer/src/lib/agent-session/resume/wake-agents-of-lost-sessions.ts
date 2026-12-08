import { useAppStore } from '@/store/index'
import { requestBackgroundTerminalWorktreeMount } from '@/components/terminal/workspace-mounting/background-terminal-worktree-mount'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { getSleepingRecordTabId } from './sleeping-agent-wake-requests'
import { rememberSessionsLostWithTheirDaemon } from './sessions-lost-with-their-daemon'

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
      requestBackgroundTerminalWorktreeMount({
        worktreeId: record.worktreeId,
        tabIds: [tabId],
        wakePaneKey: record.paneKey
      })
    }
  }
}
