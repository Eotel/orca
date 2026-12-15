import { describe, expect, it, vi } from 'vitest'
import { LostAgentRestores } from './lost-agent-restores'
import type { WorkspaceSessionState } from '../../../../shared/workspace-session/workspace-session-state-types'
import { PaneStarter } from './restored-pane-start'
import { restoredPaneResumeFields } from './restored-pane-resume-fields'

const pane = { worktreeId: 'wt', tabId: 'tab', leafId: '11111111-1111-4111-8111-111111111111' }
const paneKey = `${pane.tabId}:${pane.leafId}`

describe('PaneStarter.startWith', () => {
  it('is the one start of its pane: others join it, an attach waits for it, it settles consumed', async () => {
    const live = new Set<string>()
    const starts: string[] = []
    const shown: string[] = []
    const starter = new PaneStarter({
      boundPtyId: () => undefined,
      isLive: (id) => live.has(id),
      starting: () => shown.push('starting'),
      startEnded: () => shown.push('ended'),
      start: async () => {
        starts.push('restore')
        return { id: 'pty-restored' }
      }
    })
    let finish!: () => void
    const windowTab = starter.startWith(
      pane,
      () =>
        new Promise<{ ptyId: string }>((resolve) => {
          finish = () => {
            live.add('pty-tab')
            resolve({ ptyId: 'pty-tab' })
          }
        }),
      (created) => created.ptyId
    )
    expect(
      starter.startWith(
        pane,
        async () => ({ ptyId: 'second' }),
        (c) => c.ptyId
      )
    ).toBeNull()
    const joined = starter.ensureStarted(pane)
    let attached = false
    const attach = starter.settled(pane).then(() => {
      attached = true
    })
    await Promise.resolve()
    expect(attached).toBe(false)
    // Shown starting at once, so a view that reloads meanwhile waits instead of starting it.
    expect(shown).toEqual(['starting'])

    finish()
    await expect(windowTab).resolves.toEqual({ ptyId: 'pty-tab' })
    await expect(joined).resolves.toEqual({ id: 'pty-tab' })
    await attach
    expect(starter.liveStart(paneKey)).toBe('pty-tab')
    expect(starts).toEqual([])
    expect(shown).toEqual(['starting', 'ended'])
  })

  it('a failed start is spent too: nothing runs its startup again on its own', async () => {
    const starter = new PaneStarter({
      boundPtyId: () => undefined,
      isLive: () => false,
      start: async () => ({ id: 'pty-restored' })
    })
    const failed = starter.startWith(
      pane,
      () => Promise.reject(new Error('spawn ENOENT')),
      () => null
    )
    await expect(failed).rejects.toThrow('spawn ENOENT')
    await starter.settled(pane)
    expect(starter.isSpent(pane)).toBe(true)
    await expect(starter.ensureStarted(pane)).resolves.toBeNull()
  })
})

describe('PaneStarter restart during a start', () => {
  // restartPane's own start, and a startPane retiresBinding turned into a restart.
  it.each([
    { byLayoutCommand: true, trackAsWindowStart: true },
    { byLayoutCommand: true }
  ] as const)(
    'starts a replacement instead of adopting the in-flight terminal it stopped (#73557): %o',
    async (restartTrigger) => {
      const spawned = ['pty-resumed', 'pty-replacement']
      let finishResume!: () => void
      const starter = new PaneStarter({
        boundPtyId: () => undefined,
        // The stopped terminal has not reported its exit yet.
        isLive: () => true,
        start: () => {
          const id = spawned.shift() ?? 'pty-extra'
          return id === 'pty-resumed'
            ? new Promise((resolve) => (finishResume = () => resolve({ id })))
            : Promise.resolve({ id })
        }
      })
      const resume = starter.ensureStarted(pane, { byLayoutCommand: true })
      await Promise.resolve()
      starter.forget('pty-resumed')
      const restart = starter.ensureStarted(pane, restartTrigger)

      finishResume()
      await expect(resume).resolves.toEqual({ id: 'pty-resumed' })
      await expect(restart).resolves.toEqual({ id: 'pty-replacement' })
      expect(starter.liveStart(paneKey)).toBe('pty-replacement')
    }
  )
})

it('retains loss admission across a failed start only for the original binding', async () => {
  let bound = 'lost'
  const intents: (string | undefined)[] = []
  const starter = new PaneStarter({
    boundPtyId: () => bound,
    isLive: () => false,
    start: async (_, plan, trigger) => {
      const fields = restoredPaneResumeFields(
        {
          command: 'claude --resume saved',
          resumeProviderSession: { key: 'session_id', id: 'saved' }
        },
        { ...trigger, ...plan }
      )
      intents.push(fields.spawnIntent)
      if (intents.length === 1) {
        throw new Error('terminal_spawn_deferred:deadline')
      }
      return { id: bound }
    }
  })
  const session: WorkspaceSessionState = {
    activeRepoId: null,
    activeWorktreeId: null,
    activeTabId: null,
    tabsByWorktree: {
      wt: [
        {
          id: 'tab',
          ptyId: bound,
          worktreeId: 'wt',
          title: 'Terminal',
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    },
    terminalLayoutsByTabId: {
      tab: {
        activeLeafId: pane.leafId,
        expandedLeafId: null,
        root: { type: 'leaf', leafId: pane.leafId },
        ptyIdsByLeafId: { [pane.leafId]: bound }
      }
    },
    sleepingAgentSessionsByPaneKey: {
      'tab:1': {
        worktreeId: 'wt',
        origin: 'quit',
        paneKey: 'tab:1',
        tabId: 'tab',
        prompt: 'resume',
        state: 'done',
        capturedAt: 1,
        updatedAt: 1,
        agent: 'claude',
        providerSession: { key: 'session_id', id: 'saved' }
      }
    }
  }
  const restores = new LostAgentRestores(
    () => session,
    (target, trigger) => starter.ensureStarted(target, trigger)
  )
  vi.useFakeTimers()
  try {
    restores.request(pane, bound)
    await vi.advanceTimersByTimeAsync(0)
    expect(intents).toEqual(['lost-session-restore'])
    await vi.runOnlyPendingTimersAsync()
    expect(intents).toEqual(['lost-session-restore', 'lost-session-restore'])
  } finally {
    vi.useRealTimers()
  }
  bound = 'replacement'
  await starter.ensureStarted(pane, { automatic: true, lostSessionId: 'lost' })
  expect(intents.at(-1)).toBe('automatic-restore')
})
