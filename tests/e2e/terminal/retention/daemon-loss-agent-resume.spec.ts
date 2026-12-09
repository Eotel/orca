import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { expect } from '@stablyai/playwright-test'
import { test } from '../../desktop/electron-fixtures/orca-app'
import {
  ensureTerminalVisible,
  getActiveWorktreeId,
  switchToOtherWorktree,
  waitForActiveWorktree,
  waitForSessionReady
} from '../../desktop/renderer-probes/store'
import {
  configureGoldenStubAgent,
  getGoldenStubAgentLaunchEnv,
  launchGoldenStubAgentFromNewTab
} from '../../golden-journeys/golden-stub-agent'
import { MANUAL_TERMINAL_WORKTREE_PARK_EVENT } from '../../../../src/renderer/src/components/terminal-pane/parking/lifecycle/manual-terminal-worktree-parking'

const LOST_CONVERSATION_ID = 'e2e-daemon-loss-conversation'

test.use({ launchEnv: getGoldenStubAgentLaunchEnv() })
test.skip(process.platform === 'win32', 'reads the daemon and agent processes with ps')

type AgentPane = { tabId: string; leafId: string }

async function readActiveAgentPane(page: Page, worktreeId: string): Promise<AgentPane> {
  const pane = await page.evaluate((worktreeId) => {
    const state = window.__store?.getState()
    const tabId = state?.activeTabIdByWorktree[worktreeId] ?? state?.activeTabId
    const leafId = tabId ? state?.terminalLayoutsByTabId[tabId]?.activeLeafId : undefined
    return tabId && leafId ? { tabId, leafId } : null
  }, worktreeId)
  if (!pane) {
    throw new Error('the agent pane has no layout leaf')
  }
  return pane
}

async function recordResumableConversation(
  page: Page,
  worktreeId: string,
  pane: AgentPane
): Promise<void> {
  await page.evaluate(
    ({ worktreeId, pane, conversationId }) => {
      const now = Date.now()
      window.__store?.getState().rememberSleepingAgentSession({
        paneKey: `${pane.tabId}:${pane.leafId}`,
        tabId: pane.tabId,
        worktreeId,
        agent: 'claude',
        providerSession: { key: 'session_id', id: conversationId },
        state: 'working',
        origin: 'live',
        capturedAt: now,
        updatedAt: now,
        prompt: ''
      })
    },
    { worktreeId, pane, conversationId: LOST_CONVERSATION_ID }
  )
}

async function unmountWorktreeTerminals(
  page: Page,
  worktreeId: string,
  tabId: string
): Promise<void> {
  await page.evaluate(
    ({ worktreeId, eventName }) => {
      window.dispatchEvent(new CustomEvent(eventName, { detail: { worktreeId } }))
    },
    { worktreeId, eventName: MANUAL_TERMINAL_WORKTREE_PARK_EVENT }
  )
  await expect
    .poll(() => page.evaluate((tabId) => window.__paneManagers?.has(tabId) ?? false, tabId))
    .toBe(false)
}

async function killTerminalDaemon(electronApp: ElectronApplication): Promise<void> {
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const runtimeDir = path.join(userDataDir, 'daemon')
  const newestPidFile = readdirSync(runtimeDir)
    .filter((name) => /^daemon-v\d+\.pid$/.test(name))
    .sort((a, b) => Number(/\d+/.exec(b)?.[0]) - Number(/\d+/.exec(a)?.[0]))[0]
  if (!newestPidFile) {
    throw new Error(`no daemon pid file in ${runtimeDir}`)
  }
  const pidFile: unknown = JSON.parse(readFileSync(path.join(runtimeDir, newestPidFile), 'utf8'))
  const pid =
    typeof pidFile === 'object' && pidFile !== null && 'pid' in pidFile ? pidFile.pid : null
  if (typeof pid !== 'number') {
    throw new Error(`no daemon pid in ${newestPidFile}`)
  }
  const command = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' })
  expect(command, 'only the daemon this build launched may be killed').toContain(process.cwd())
  process.kill(pid, 'SIGKILL')
}

function resumedConversationProcesses(): string[] {
  return execFileSync('ps', ['-A', '-o', 'command='], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => line.includes('golden-stub-agent') && line.includes(LOST_CONVERSATION_ID))
}

test('resumes an agent of an unmounted workspace once its terminal daemon dies', async ({
  orcaPage,
  electronApp
}) => {
  await waitForSessionReady(orcaPage)
  const agentWorktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await configureGoldenStubAgent(orcaPage, { agent: 'claude' })
  await launchGoldenStubAgentFromNewTab(orcaPage, /^Claude(?:\s|$)/i)
  const agentPane = await readActiveAgentPane(orcaPage, agentWorktreeId)
  await recordResumableConversation(orcaPage, agentWorktreeId, agentPane)

  const shownWorktreeId = await switchToOtherWorktree(orcaPage, agentWorktreeId)
  expect(shownWorktreeId).not.toBeNull()
  await expect.poll(() => getActiveWorktreeId(orcaPage)).toBe(shownWorktreeId)
  await unmountWorktreeTerminals(orcaPage, agentWorktreeId, agentPane.tabId)
  expect(resumedConversationProcesses()).toEqual([])

  await killTerminalDaemon(electronApp)

  await expect
    .poll(resumedConversationProcesses, {
      timeout: 60_000,
      message: 'the agent of the unmounted workspace was not resumed'
    })
    .not.toEqual([])
  expect(await getActiveWorktreeId(orcaPage)).toBe(shownWorktreeId)
})
