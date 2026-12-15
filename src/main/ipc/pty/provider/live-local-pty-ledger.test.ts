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

const DAEMON = 'daemon-1'

function list(ledger: LiveLocalPtyLedger, ids: string[], daemon: string | null = DAEMON): void {
  ledger.finishListing(ledger.startListing(), ids, daemon)
}

it('names after a restart only the sessions that were live when the previous run ended', async () => {
  const previousRun = await LiveLocalPtyLedger.open(ledgerPath)
  list(previousRun, ['lost-with-daemon', 'exited', 'still-live'])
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
  list(firstRun, ['lost-with-daemon'])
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
  list(run, ['ended-while-unattached', 'lost-with-daemon'])
  run.noteConnectionLost('lost-with-daemon')
  const listing = run.startListing()
  run.noteLive('spawned-during-listing')
  run.noteLive('printed-then-exited')
  run.noteExit('printed-then-exited')
  run.finishListing(listing, ['printed-then-exited'], DAEMON)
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
  run.finishListing(exitListing, [], DAEMON)
  run.close()
  run.finishListing(startupListing, ['stopped-at-quit'], DAEMON)
  run.noteLive('printed-after-close')
  await run.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(nextRun.liveAtPreviousExit(['stopped-at-quit', 'printed-after-close'])).toEqual([])
})

it('keeps sessions of a replaced daemon when the listing comes from its replacement', async () => {
  const run = await LiveLocalPtyLedger.open(ledgerPath)
  list(run, ['on-first-daemon'])
  list(run, ['on-replacement'], 'daemon-2')
  await run.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(nextRun.liveAtPreviousExit(['on-first-daemon', 'on-replacement'])).toEqual([
    'on-first-daemon',
    'on-replacement'
  ])
})

it('keeps the previous record until a daemon has answered a listing', async () => {
  const previousRun = await LiveLocalPtyLedger.open(ledgerPath)
  list(previousRun, ['previous'])
  await previousRun.flush()
  const runWithoutDaemon = await LiveLocalPtyLedger.open(ledgerPath)
  runWithoutDaemon.noteLive('fallback-shell')
  await runWithoutDaemon.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(nextRun.liveAtPreviousExit(['previous', 'fallback-shell'])).toEqual(['previous'])
})

it('names no session after a quit that stopped the daemon', async () => {
  const run = await LiveLocalPtyLedger.open(ledgerPath)
  list(run, ['stopped-with-daemon'])
  run.noteConnectionLost('stopped-with-daemon')
  run.recordDaemonStopped()
  await run.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(nextRun.liveAtPreviousExit(['stopped-with-daemon'])).toEqual([])
})

it('drops after an idle daemon swap only the sessions recorded before it', async () => {
  const run = await LiveLocalPtyLedger.open(ledgerPath)
  list(run, ['ended-on-idle-daemon'])
  run.noteIdleDaemonReplaced()
  run.noteLive('started-after-swap')
  list(run, ['on-replacement'], 'daemon-2')
  await run.flush()

  const nextRun = await LiveLocalPtyLedger.open(ledgerPath)

  expect(
    nextRun.liveAtPreviousExit(['ended-on-idle-daemon', 'started-after-swap', 'on-replacement'])
  ).toEqual(['started-after-swap', 'on-replacement'])
})

it('recovers only missing terminals live at quit or lost in this run, until they return', async () => {
  const previous = await LiveLocalPtyLedger.open(ledgerPath)
  list(previous, ['gone', 'ended', 'survived'])
  previous.noteExit('ended')
  await previous.flush()
  const run = await LiveLocalPtyLedger.open(ledgerPath)
  expect(run.beginLossCheck()(new Set(['survived']))).toEqual(new Set(['gone']))
  run.noteLive('gone')
  run.noteExit('gone')
  run.noteLive('survived')
  run.noteConnectionLost('survived')
  expect(run.beginLossCheck()(new Set())).toEqual(new Set(['survived']))
  expect(run.beginLossCheck()(new Set(['survived']))).toEqual(new Set())
  run.noteExit('survived')
  expect(run.beginLossCheck()(new Set())).toEqual(new Set())
})

it('keeps a second loss during a census for the next census', async () => {
  const run = await LiveLocalPtyLedger.open(ledgerPath)
  run.noteLive('agent')
  run.noteConnectionLost('agent')
  const finish = run.beginLossCheck()
  run.noteConnectionLost('agent')
  expect(finish(new Set(['agent']))).toEqual(new Set())
  expect(run.beginLossCheck()(new Set())).toEqual(new Set(['agent']))
})
