import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LiveLocalPtyLedger } from './live-local-pty-ledger'

let dir: string
let ledgerPath: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'live-local-pty-ledger-'))
  ledgerPath = join(dir, 'terminal-live-sessions.json')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

it('names after a restart only the sessions that were live when the previous run ended', async () => {
  const previousRun = await LiveLocalPtyLedger.open(ledgerPath)
  for (const id of ['lost-with-daemon', 'exited', 'still-live']) {
    previousRun.noteLive(id)
  }
  previousRun.noteExit('exited')
  previousRun.noteConnectionLost('lost-with-daemon')
  previousRun.noteExit('lost-with-daemon')
  await previousRun.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(
    nextRun.liveAtPreviousExit(['lost-with-daemon', 'exited', 'still-live', 'never-live'])
  ).toEqual(['lost-with-daemon', 'still-live'])
})

it('keeps the previous record while a run has seen no session', async () => {
  const firstRun = await LiveLocalPtyLedger.open(ledgerPath)
  firstRun.noteLive('lost-with-daemon')
  await firstRun.flush()
  await (await LiveLocalPtyLedger.open(ledgerPath)).flush()

  const thirdRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(thirdRun.liveAtPreviousExit(['lost-with-daemon'])).toEqual(['lost-with-daemon'])
})

it('names no session when no run has recorded one', async () => {
  const firstRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(firstRun.liveAtPreviousExit(['lost-pty'])).toEqual([])
})
