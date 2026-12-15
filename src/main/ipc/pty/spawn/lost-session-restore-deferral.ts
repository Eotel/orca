import { readTerminalSpawnDeferral } from '../../../../shared/terminal/pty/admission/spawn-admission-contract'
import type { ReplacedPaneOwner } from '../pane/replaced-pane-owner'

/** A lost session's restore that admission deferred keeps its binding, so the retry resumes it. */
export function keepsDeferredLostRestoreBinding(
  ctx: { spawnOptions: { spawnIntent?: unknown }; replacedPaneOwner?: ReplacedPaneOwner | null },
  sessionId: string | undefined,
  error: unknown
): boolean {
  return (
    ctx.spawnOptions.spawnIntent === 'lost-session-restore' &&
    ctx.replacedPaneOwner?.ptyId === sessionId &&
    readTerminalSpawnDeferral(error) !== null
  )
}
