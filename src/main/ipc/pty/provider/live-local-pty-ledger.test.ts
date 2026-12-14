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

it('takes a listing as the whole record, except sessions lost with their daemon', async () => {
  const run = await LiveLocalPtyLedger.open(ledgerPath)
  run.noteLive('ended-while-unattached')
  run.noteLive('lost-with-daemon')
  run.noteConnectionLost('lost-with-daemon')
  const listing = run.startListing()
  run.noteLive('spawned-during-listing')
  run.noteLive('printed-then-exited')
  run.noteExit('printed-then-exited')
  run.finishListing(listing, ['printed-then-exited'])
  await run.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(
    nextRun.liveAtPreviousExit([
      'ended-while-unattached',
      'lost-with-daemon',
      'spawned-during-listing',
      'printed-then-exited'
    ])
  ).toEqual(['lost-with-daemon', 'spawned-during-listing'])
})

it('ignores a listing that a later one replaced, and changes after the record closed', async () => {
  const run = await LiveLocalPtyLedger.open(ledgerPath)
  const startupListing = run.startListing()
  const exitListing = run.startListing()
  run.finishListing(exitListing, [])
  run.close()
  run.finishListing(startupListing, ['stopped-at-quit'])
  run.noteLive('printed-after-close')
  await run.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(nextRun.liveAtPreviousExit(['stopped-at-quit', 'printed-after-close'])).toEqual([])
})
