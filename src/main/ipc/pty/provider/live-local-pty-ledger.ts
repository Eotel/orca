import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { durableWriteTempPath, writeFileDurable } from '../../../filesystem/durable-file-write'
import { localProvider } from './registry'

const LEDGER_FILE_NAME = 'terminal-live-sessions.json'
const LEDGER_VERSION = 1
const FLUSH_DELAY_MS = 1_000
const EXIT_LISTING_BUDGET_MS = 1_500

async function readLedgerPtyIds(path: string): Promise<ReadonlySet<string>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'version' in parsed &&
      parsed.version === LEDGER_VERSION &&
      'ptyIds' in parsed &&
      Array.isArray(parsed.ptyIds)
    ) {
      return new Set(parsed.ptyIds.filter((id): id is string => typeof id === 'string'))
    }
  } catch {
    return new Set()
  }
  return new Set()
}

/** Local sessions live in this run, kept across restarts so startup reopens only those lost since. */
export class LiveLocalPtyLedger {
  private readonly livePtyIds = new Set<string>()
  // A session its daemon took down stays recorded, so the next start can reopen its agent.
  private readonly lostWithConnection = new Set<string>()
  private notedDuringListing: Set<string> | null = null
  private changed = false
  private writing: Promise<void> = Promise.resolve()

  private constructor(
    private readonly path: string,
    private readonly previousExitLivePtyIds: ReadonlySet<string>
  ) {}

  static async open(path: string): Promise<LiveLocalPtyLedger> {
    return new LiveLocalPtyLedger(path, await readLedgerPtyIds(path))
  }

  liveAtPreviousExit(ptyIds: readonly string[]): string[] {
    return ptyIds.filter((id) => this.previousExitLivePtyIds.has(id))
  }

  /** Returns whether the record changed; cheap enough for every output chunk. */
  noteLive(ptyId: string): boolean {
    this.notedDuringListing?.add(ptyId)
    this.lostWithConnection.delete(ptyId)
    if (this.livePtyIds.has(ptyId)) {
      return false
    }
    this.livePtyIds.add(ptyId)
    this.changed = true
    return true
  }

  noteConnectionLost(ptyId: string): void {
    if (this.livePtyIds.has(ptyId)) {
      this.lostWithConnection.add(ptyId)
    }
  }

  noteExit(ptyId: string): boolean {
    if (this.lostWithConnection.has(ptyId) || !this.livePtyIds.delete(ptyId)) {
      return false
    }
    this.changed = true
    return true
  }

  startListing(): void {
    this.notedDuringListing = new Set()
  }

  /** A listing is the whole truth, empty or not; sessions seen while it ran are newer than it. */
  finishListing(listedPtyIds: Iterable<string>): void {
    const noted = this.notedDuringListing ?? new Set<string>()
    this.notedDuringListing = null
    this.livePtyIds.clear()
    this.lostWithConnection.clear()
    for (const id of [...listedPtyIds, ...noted]) {
      this.livePtyIds.add(id)
    }
    this.changed = true
  }

  abandonListing(): void {
    this.notedDuringListing = null
  }

  /** Writes only after a change, so a run that never reached its daemon keeps the previous record. */
  flush(): Promise<void> {
    this.writing = this.writing.then(() => this.writeIfChanged())
    return this.writing
  }

  private async writeIfChanged(): Promise<void> {
    if (!this.changed) {
      return
    }
    this.changed = false
    const payload = JSON.stringify({ version: LEDGER_VERSION, ptyIds: [...this.livePtyIds] })
    try {
      await writeFileDurable(durableWriteTempPath(this.path), this.path, payload, 0o600)
    } catch {
      this.changed = true
    }
  }
}

let ledgerOpening: Promise<LiveLocalPtyLedger | null> | null = null
let activeLedger: LiveLocalPtyLedger | null = null
let flushTimer: ReturnType<typeof setTimeout> | null = null

function scheduleFlush(ledger: LiveLocalPtyLedger): void {
  flushTimer ??= setTimeout(() => {
    flushTimer = null
    void ledger.flush()
  }, FLUSH_DELAY_MS)
  flushTimer.unref?.()
}

async function recordListedLocalPtys(
  ledger: LiveLocalPtyLedger,
  deadlineMs?: number
): Promise<void> {
  ledger.startListing()
  try {
    const listed = await localProvider.listProcesses(
      deadlineMs === undefined ? undefined : { deadlineMs }
    )
    ledger.finishListing(listed.map((process) => process.id))
  } catch {
    // An unreachable daemon proves nothing about its sessions; output and exits keep the record.
    ledger.abandonListing()
  }
}

async function recordSurvivingLocalPtys(
  ledger: LiveLocalPtyLedger,
  providerReady: () => Promise<void> | undefined
): Promise<void> {
  await Promise.resolve(providerReady()).catch(() => undefined)
  await recordListedLocalPtys(ledger)
  scheduleFlush(ledger)
}

/** Once per main process: the previous record is read before this run writes its own. */
export function startLiveLocalPtyLedger(providerReady: () => Promise<void> | undefined): void {
  if (ledgerOpening) {
    return
  }
  ledgerOpening = LiveLocalPtyLedger.open(
    join(getAppEnvironment().getPath('userData'), LEDGER_FILE_NAME)
  ).then(
    (ledger) => {
      activeLedger = ledger
      void recordSurvivingLocalPtys(ledger, providerReady)
      return ledger
    },
    () => null
  )
}

export async function localPtySessionsLiveAtPreviousExit(
  ptyIds: readonly string[]
): Promise<string[]> {
  return (await ledgerOpening)?.liveAtPreviousExit(ptyIds) ?? []
}

/** Before the daemon client goes: a quit that stops the daemon ends its sessions on purpose. */
export async function recordLiveLocalPtysAtExit(options: { daemonStops: boolean }): Promise<void> {
  const ledger = activeLedger
  if (!ledger) {
    return
  }
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (options.daemonStops) {
    ledger.finishListing([])
  } else {
    await recordListedLocalPtys(ledger, Date.now() + EXIT_LISTING_BUDGET_MS)
  }
  await ledger.flush()
}

export function noteLocalPtyLive(ptyId: string): void {
  if (activeLedger?.noteLive(ptyId)) {
    scheduleFlush(activeLedger)
  }
}

export function noteLocalPtyConnectionLost(ptyId: string): void {
  activeLedger?.noteConnectionLost(ptyId)
}

export function noteLocalPtyExit(ptyId: string): void {
  if (activeLedger?.noteExit(ptyId)) {
    scheduleFlush(activeLedger)
  }
}
