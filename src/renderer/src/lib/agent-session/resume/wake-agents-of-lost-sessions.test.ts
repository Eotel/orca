import { beforeEach, expect, it, vi } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { TerminalLayoutSnapshot } from '../../../../../shared/workspace-layout/terminal-tab-types'

const state = vi.hoisted(
  (): {
    sleepingAgentSessionsByPaneKey: Record<string, SleepingAgentSessionRecord>
    terminalLayoutsByTabId: Record<string, TerminalLayoutSnapshot>
    unifiedTabsByWorktree: Record<string, never[]>
    deleteStateByWorktreeId: Record<string, never>
    getKnownWorktreeById: () => undefined
  } => ({
    sleepingAgentSessionsByPaneKey: {},
    terminalLayoutsByTabId: {},
    unifiedTabsByWorktree: {},
    deleteStateByWorktreeId: {},
    getKnownWorktreeById: () => undefined
  })
)
vi.mock('@/store/index', () => ({
  useAppStore: { getState: () => state, subscribe: () => () => {} }
}))
import { takePendingBackgroundTerminalWorktreeMount } from '@/components/terminal/workspace-mounting/background-terminal-worktree-mount'
import { takeSleepingAgentWakeRequest } from './sleeping-agent-wake-requests'
import { registerHibernatedAgentWakeOwner } from './hibernated-agent-wake-owners'
import {
  wakeAgentPanesLostSincePreviousExit,
  wakeAgentPanesOfLostSessions
} from './wake-agents-of-lost-sessions'

const WORKING_LEAF = '11111111-1111-4111-8111-111111111111'
const SLEEPING_LEAF = '22222222-2222-4222-8222-222222222222'
const OTHER_TAB_LEAF = '33333333-3333-4333-8333-333333333333'

function agentRecord(
  tabId: string,
  leafId: string,
  worktreeId: string
): SleepingAgentSessionRecord {
  return {
    paneKey: `${tabId}:${leafId}`,
    tabId,
    worktreeId,
    agent: 'claude',
    providerSession: { key: 'session_id', id: `${tabId}-${leafId}` },
    state: 'done',
    origin: 'live',
    capturedAt: 1,
    updatedAt: 1,
    prompt: ''
  }
}

function layoutBinding(ptyIdsByLeafId: Record<string, string>): TerminalLayoutSnapshot {
  return { root: null, activeLeafId: null, expandedLeafId: null, ptyIdsByLeafId }
}

beforeEach(() => {
  takePendingBackgroundTerminalWorktreeMount('workspace')
  takePendingBackgroundTerminalWorktreeMount('other-workspace')
})

it('reopens an agent whose terminal session was lost, even in a workspace that is not shown', () => {
  const working = agentRecord('tab', WORKING_LEAF, 'workspace')
  state.sleepingAgentSessionsByPaneKey = { [working.paneKey]: working }
  state.terminalLayoutsByTabId = { tab: layoutBinding({ [WORKING_LEAF]: 'lost-pty' }) }

  wakeAgentPanesOfLostSessions(new Set(['lost-pty']))

  expect(takePendingBackgroundTerminalWorktreeMount('workspace')).toEqual({
    worktreeId: 'workspace',
    tabIds: ['tab']
  })
  expect(takeSleepingAgentWakeRequest(working)).toBe(true)
})

it('wakes in place an agent whose mounted pane already holds its resume', () => {
  const held = agentRecord('tab', WORKING_LEAF, 'workspace')
  state.sleepingAgentSessionsByPaneKey = { [held.paneKey]: held }
  state.terminalLayoutsByTabId = { tab: layoutBinding({ [WORKING_LEAF]: 'lost-pty' }) }
  const wokenPaneKeys: string[] = []
  const release = registerHibernatedAgentWakeOwner({
    worktreeId: 'workspace',
    tabId: 'tab',
    wake: (detail) => {
      if (detail.paneKey) {
        wokenPaneKeys.push(detail.paneKey)
        detail.wokenClaimKeys?.add(detail.paneKey)
      }
    }
  })

  wakeAgentPanesOfLostSessions(new Set(['lost-pty']))
  release()

  expect(wokenPaneKeys).toEqual([held.paneKey])
  expect(takePendingBackgroundTerminalWorktreeMount('workspace')).toBeNull()
})

it('leaves an agent alone while its terminal session is still alive', () => {
  const working = agentRecord('other-tab', OTHER_TAB_LEAF, 'other-workspace')
  state.sleepingAgentSessionsByPaneKey = { [working.paneKey]: working }
  state.terminalLayoutsByTabId = { 'other-tab': layoutBinding({ [OTHER_TAB_LEAF]: 'live-pty' }) }

  wakeAgentPanesOfLostSessions(new Set(['lost-pty']))

  expect(takePendingBackgroundTerminalWorktreeMount('other-workspace')).toBeNull()
  expect(takeSleepingAgentWakeRequest(working)).toBe(false)
})

it('keeps an agent asleep when it was hibernated before the session loss', () => {
  const working = agentRecord('tab', WORKING_LEAF, 'workspace')
  const hibernated = {
    ...agentRecord('tab', SLEEPING_LEAF, 'workspace'),
    origin: 'worktree-sleep' as const
  }
  state.sleepingAgentSessionsByPaneKey = {
    [working.paneKey]: working,
    [hibernated.paneKey]: hibernated
  }
  state.terminalLayoutsByTabId = { tab: layoutBinding({ [WORKING_LEAF]: 'lost-pty' }) }

  wakeAgentPanesOfLostSessions(new Set(['lost-pty']))

  expect(takeSleepingAgentWakeRequest(hibernated)).toBe(false)
})

it('reopens at startup only the agents whose terminal was live when Orca last exited', async () => {
  const lostWithDaemon = agentRecord('tab', WORKING_LEAF, 'workspace')
  const goneLongBefore = agentRecord('other-tab', OTHER_TAB_LEAF, 'other-workspace')
  state.sleepingAgentSessionsByPaneKey = {
    [lostWithDaemon.paneKey]: lostWithDaemon,
    [goneLongBefore.paneKey]: goneLongBefore
  }
  state.terminalLayoutsByTabId = {
    tab: layoutBinding({ [WORKING_LEAF]: 'lost-pty' }),
    'other-tab': layoutBinding({ [OTHER_TAB_LEAF]: 'stale-pty' })
  }

  await wakeAgentPanesLostSincePreviousExit(['lost-pty', 'stale-pty'], async (ids) =>
    ids.filter((id) => id === 'lost-pty')
  )

  expect(takeSleepingAgentWakeRequest(lostWithDaemon)).toBe(true)
  expect(takeSleepingAgentWakeRequest(goneLongBefore)).toBe(false)
  expect(takePendingBackgroundTerminalWorktreeMount('other-workspace')).toBeNull()
})
