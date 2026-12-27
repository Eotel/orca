// A start takes the spawn lease of the list its workspace names, on the Home it runs in: a teammate's
// own start is never refused by, nor wakes, the owner's sleep of the Home (worktree-terminal-sleep-key.ts).
import { expect, it } from 'vitest'
import { clearHostQuitPending, markHostQuitPending } from '../../../host/host-shutdown-state'
import { LocalPtyHostShuttingDownError } from '../provider/local-startup-promises'
import { WindowOwnershipService } from '../../../runtime/window-ownership/window-ownership'
import { TerminalSpawnDeferredError } from '../../../daemon/admission/terminal-spawn-deferred-error'
import { runPtySpawn } from './spawn-operation'
import { createRuntimePtySpawnState } from '../runtime/spawn-state'
import type { PtyRuntimeControllerDeps } from '../runtime/controller-deps'

it('cannot steal a plain restore binding after the worktree lease yields', async () => {
  const windowOwnership = new WindowOwnershipService()
  let held = true
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the restore is refused at the worktree lease boundary.
  const deps = {
    runtime: {
      parts: {
        window: { windowOwnership },
        ptyHost: {
          acquireWorktreeTerminalSpawn: async () => {
            held = false
            return () => {}
          }
        }
      }
    },
    getLocalPtyStartupPromise: () => undefined,
    resolvePtySpawnStartupCwd: () => '/'
  } as unknown as PtyRuntimeControllerDeps
  const state = createRuntimePtySpawnState(deps, {
    cols: 80,
    rows: 24,
    worktreeId: 'folder:f-1',
    sessionId: 'saved'
  })
  const validateAttach = () => {
    if (!held) {
      throw new Error('terminal_pane_owner_changed')
    }
  }
  await expect(
    runPtySpawn({
      state,
      prepare: async () => {},
      adoption: () => ({ renderer: true, validateAttach }),
      facts: () => ({ sessionId: 'saved', paneKey: null, validateDispatch: validateAttach }),
      commit: async () => {
        throw new Error('unreachable')
      }
    })
  ).rejects.toThrow('terminal_pane_owner_changed')
  expect(windowOwnership.hasPtyBinding('saved')).toBe(false)
})

function freshSpawnState() {
  const windowOwnership = new WindowOwnershipService()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: these starts stop before reaching the provider.
  const deps = {
    runtime: {
      parts: {
        window: { windowOwnership },
        registry: { beginPtyRegistration: () => ({}), cancelPendingPtyRegistration: () => {} },
        resume: {},
        output: { getPtyOutputSequence: () => 0 },
        ptyHost: {
          acquireWorktreeTerminalSpawn: async () => () => {},
          ptyExecutionContexts: { prepare: () => undefined }
        }
      }
    },
    getLocalPtyStartupPromise: () => undefined,
    resolvePtySpawnStartupCwd: () => '/'
  } as unknown as PtyRuntimeControllerDeps
  const state = createRuntimePtySpawnState(deps, { cols: 80, rows: 24, worktreeId: 'folder:f-1' })
  return { state, windowOwnership }
}

it('leaves no minted binding after a pending quit cancels dispatch and is vetoed', async () => {
  const { state, windowOwnership } = freshSpawnState()
  try {
    await expect(
      runPtySpawn({
        state,
        prepare: async () => {
          state.ownsNewIncarnation = true
          state.effectiveSessionAppId = 'canceled'
          markHostQuitPending()
        },
        facts: () => ({ sessionId: 'canceled', paneKey: null }),
        commit: async () => {
          throw new Error('unreachable')
        }
      })
    ).rejects.toBeInstanceOf(LocalPtyHostShuttingDownError)
  } finally {
    clearHostQuitPending()
  }
  expect(windowOwnership.hasPtyBinding('canceled')).toBe(false)
})

it('keeps the original binding for a deferred lost agent but releases it on launch failure', async () => {
  const worktreeId = 'repo::/workspace'
  const pane = {
    worktreeId,
    tabId: 'tab',
    leafId: '11111111-1111-4111-8111-111111111111',
    hostId: undefined
  }
  const sessionId = `${worktreeId}@@agent`
  let binding: string | undefined = sessionId
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the inherited operation only needs startup, cwd and binding retirement before rejection.
  const deps = {
    getLocalPtyStartupPromise: () => undefined,
    resolvePtySpawnStartupCwd: () => '/workspace',
    store: {
      parts: {
        ptyBindings: {
          retirePtyBinding: async () => {
            binding = undefined
            return true
          }
        }
      }
    }
  } as unknown as PtyRuntimeControllerDeps
  const reject = (error: Error) => {
    const state = createRuntimePtySpawnState(deps, {
      cols: 80,
      rows: 24,
      sessionId,
      worktreeId,
      paneSpawnOperation: { mustExist: true, replacedOwner: { ptyId: sessionId, pane } }
    })
    state.spawnOptions.spawnIntent = 'lost-session-restore'
    return runPtySpawn({
      state,
      prepare: async () => {
        throw error
      },
      facts: () => ({ sessionId, paneKey: null }),
      commit: async () => {
        throw new Error('unreachable')
      }
    })
  }
  await expect(reject(new TerminalSpawnDeferredError('deadline'))).rejects.toThrow(
    'terminal_spawn_deferred:deadline'
  )
  expect(binding).toBe(sessionId)
  await expect(reject(new Error('ENOENT'))).rejects.toThrow('ENOENT')
  expect(binding).toBeUndefined()
})
