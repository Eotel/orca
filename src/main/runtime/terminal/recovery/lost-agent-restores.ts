import { agentProviderSessionsEqual } from '../../../../shared/agent-session/lifecycle/resume/agent-provider-session-equality'
import { readTerminalSpawnDeferral } from '../../../../shared/terminal/pty/admission/spawn-admission-contract'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { isHostShuttingDown } from '../../../startup/quit/host-shutdown-state'
import { findPaneSleepingRecord } from '../../session-lifecycle/projection/pane-sleeping-record'
import { storedPaneBindingIn } from '../../session-lifecycle/projection/stored-pane-binding'
import type { RestoredPane, RestoredPaneTrigger, StartedPty } from './restored-pane-start'

const FIRST_RETRY_MS = 30_000
const MAX_RETRY_MS = 5 * 60_000

export class LostAgentRestores {
  private readonly pending = new Set<string>()
  private retries = Promise.resolve()

  constructor(
    private readonly session: () => WorkspaceSessionState | null | undefined,
    private readonly start: (
      pane: RestoredPane,
      trigger: RestoredPaneTrigger
    ) => Promise<StartedPty | null>
  ) {}

  request(pane: RestoredPane, ptyId: string): void {
    const key = JSON.stringify([pane.worktreeId, pane.tabId, pane.leafId, ptyId])
    if (this.pending.has(key) || isHostShuttingDown()) {
      return
    }
    const target = { parentTabId: pane.tabId, leafId: pane.leafId }
    const original = findPaneSleepingRecord(this.session(), pane.worktreeId, target)?.record
    if (!original || original.origin === 'worktree-sleep') {
      return
    }
    this.pending.add(key)
    const attempt = async (delay: number): Promise<void> => {
      const session = this.session()
      const current = findPaneSleepingRecord(session, pane.worktreeId, target)?.record
      if (
        !isHostShuttingDown() &&
        storedPaneBindingIn(session, pane) === ptyId &&
        current &&
        current.origin !== 'worktree-sleep' &&
        current.agent === original.agent &&
        agentProviderSessionsEqual(
          original.agent,
          original.providerSession,
          current.providerSession
        )
      ) {
        try {
          await this.start(pane, { automatic: true, lostSessionId: ptyId })
        } catch (error) {
          if (readTerminalSpawnDeferral(error)) {
            setTimeout(() => {
              this.retries = this.retries.then(() => attempt(Math.min(delay * 2, MAX_RETRY_MS)))
            }, delay).unref?.()
            return
          }
          console.warn('[layout] lost agent resume failed', error)
        }
      }
      this.pending.delete(key)
    }
    void attempt(FIRST_RETRY_MS)
  }
}
