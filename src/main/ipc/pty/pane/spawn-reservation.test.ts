import { expect, it } from 'vitest'
import { PANE_NOT_LIVE_ERROR } from '../../../../shared/terminal/pty/lifecycle/pane-attach-only-view'
import { joinPaneSpawn, rejectPaneSpawnReservation, reservePaneSpawn } from './spawn-reservation'

it('lets main acquire the pane when a concurrent attach finds no terminal', async () => {
  const view = reservePaneSpawn('lost-pane')
  const start = joinPaneSpawn(view)
  rejectPaneSpawnReservation('lost-pane', view, new Error(PANE_NOT_LIVE_ERROR))
  await expect(start).resolves.toBeNull()
})
