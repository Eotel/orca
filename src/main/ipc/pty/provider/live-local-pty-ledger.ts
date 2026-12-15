import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { durableWriteTempPath, writeFileDurable } from '../../../filesystem/durable-file-write'
import { readDaemonPidRecordAsync } from '../../../daemon/endpoint/identity/daemon-endpoint-incarnation'
import {
  getDaemonEndpointFacts,
  listLiveDaemonPtyIds
} from '../../../daemon/providers/lifecycle/daemon-provider-state'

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

type PendingListing = { readonly live: Set<string>; readonly exited: Set<string> }

/** Local sessions live in this run, kept across restarts so startup reopens only those lost since. */
export class LiveLocalPtyLedger {
  private readonly livePtyIds = new Set<string>()
  // A session its daemon took down stays recorded, so the next start can reopen its agent.
  private readonly lostWithConnection = new Map<string, symbol>()
  private listing: PendingListing | null = null
  // Unset until a daemon answers a listing: before that, this run knows nothing worth writing.
  private listedDaemon: string | null | undefined = undefined
  // Recorded when an idle daemon was swapped; the next listing drops those it does not name.
  private endedUnlessListed: ReadonlySet<string> = new Set()
  private closed = false
  private changed = false
  private writing: Promise<void> = Promise.resolve()

  private constructor(
    private readonly path: string,
    private readonly previousExitLivePtyIds: ReadonlySet<string>
  ) {
    this.unseenSinceExit = new Set(previousExitLivePtyIds)
  }

  private readonly unseenSinceExit: Set<string>

  static async open(path: string): Promise<LiveLocalPtyLedger> {
    return new LiveLocalPtyLedger(path, await readLedgerPtyIds(path))
  }

  liveAtPreviousExit(ptyIds: readonly string[]): string[] {
    return ptyIds.filter((id) => this.previousExitLivePtyIds.has(id))
  }

  beginLossCheck() {
    const pending = new Map(this.lostWithConnection)
    return (live: ReadonlySet<string>): ReadonlySet<string> => {
      for (const id of live) {
        this.unseenSinceExit.delete(id)
      }
      const lost = new Set(this.unseenSinceExit)
      for (const [id, loss] of pending) {
        if (this.lostWithConnection.get(id) !== loss) {
          continue
        }
        if (live.has(id)) {
          this.lostWithConnection.delete(id)
        } else {
          lost.add(id)
        }
      }
      return lost
    }
  }

  /** Returns whether the record changed; cheap enough for every output chunk. */
  noteLive(ptyId: string): boolean {
    if (this.closed) {
      return false
    }
    this.unseenSinceExit.delete(ptyId)
    this.listing?.live.add(ptyId)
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
      this.lostWithConnection.set(ptyId, Symbol())
    }
  }

  noteExit(ptyId: string): boolean {
    if (this.closed || this.lostWithConnection.has(ptyId)) {
      return false
    }
    this.unseenSinceExit.delete(ptyId)
    this.listing?.live.delete(ptyId)
    this.listing?.exited.add(ptyId)
    if (!this.livePtyIds.delete(ptyId)) {
      return false
    }
    this.changed = true
    return true
  }

  /** A later listing supersedes this one. */
  startListing(): PendingListing {
    this.listing = { live: new Set(), exited: new Set() }
    return this.listing
  }

  /**
   * A listing from the daemon of the first listing is the whole truth, empty or not, apart from
   * what changed while it ran and sessions lost with their daemon. One from a replacement daemon
   * cannot know the sessions of the one it replaced, so it only adds.
   */
  finishListing(
    listing: PendingListing,
    listedPtyIds: Iterable<string>,
    daemon: string | null
  ): void {
    if (this.closed || this.listing !== listing) {
      return
    }
    this.listing = null
    if (this.listedDaemon === undefined || this.listedDaemon === daemon) {
      this.listedDaemon = daemon
      this.livePtyIds.clear()
    }
    const listed = new Set(listedPtyIds)
    for (const id of listed) {
      this.unseenSinceExit.delete(id)
    }
    for (const id of this.endedUnlessListed) {
      if (!listed.has(id)) {
        this.livePtyIds.delete(id)
      }
    }
    this.endedUnlessListed = new Set()
    for (const id of [...listed, ...listing.live, ...this.lostWithConnection.keys()]) {
      if (!listing.exited.has(id) || this.lostWithConnection.has(id)) {
        this.livePtyIds.add(id)
      }
    }
    this.changed = true
  }

  abandonListing(listing: PendingListing): void {
    if (this.listing === listing) {
      this.listing = null
    }
  }

  /** Orca swaps an outdated daemon only once it owns no live session, so none of its sessions was lost. */
  noteIdleDaemonReplaced(): void {
    this.endedUnlessListed = new Set(
      [...this.livePtyIds].filter((id) => !this.lostWithConnection.has(id))
    )
  }

  recordDaemonStopped(): void {
    if (this.closed) {
      return
    }
    this.listing = null
    this.listedDaemon ??= null
    this.livePtyIds.clear()
    this.lostWithConnection.clear()
    this.changed = true
  }

  /** The record at quit is final; nothing a late listing or event says may change it. */
  close(): void {
    this.closed = true
    this.listing = null
  }

  /** Writes only after a change, so a run that never reached its daemon keeps the previous record. */
  flush(): Promise<void> {
    this.writing = this.writing.then(() => this.writeIfChanged())
    return this.writing
  }

  private async writeIfChanged(): Promise<void> {
    if (!this.changed || this.listedDaemon === undefined) {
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

function withinBudget<T>(work: Promise<T>, budgetMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expiry = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), budgetMs)
    timer.unref?.()
  })
  return Promise.race([work, expiry]).finally(() => clearTimeout(timer))
}

async function readDaemonIdentity(): Promise<string | null> {
  const record = await readDaemonPidRecordAsync(getDaemonEndpointFacts()?.pidPath ?? null)
  return record ? `${record.pid}:${record.startedAtMs}:${record.launchNonce}` : null
}

async function recordListedLocalPtys(ledger: LiveLocalPtyLedger, budgetMs?: number): Promise<void> {
  const listing = ledger.startListing()
  const daemonBefore = await readDaemonIdentity()
  const listingDone = listLiveDaemonPtyIds().catch(() => null)
  // Null when no daemon answered: an in-process fallback or a dead daemon proves nothing.
  const listed = await (budgetMs === undefined ? listingDone : withinBudget(listingDone, budgetMs))
  const daemonAfter = await readDaemonIdentity()
  if (!listed) {
    ledger.abandonListing(listing)
    return
  }
  // A daemon respawned for this very listing is a replacement too.
  ledger.finishListing(
    listing,
    listed,
    daemonBefore === daemonAfter ? daemonAfter : `replaced:${daemonAfter}`
  )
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
export async function recordLiveLocalPtysAtExit(daemonStops: () => boolean): Promise<void> {
  const ledger = activeLedger
  if (!ledger) {
    return
  }
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (!daemonStops()) {
    await recordListedLocalPtys(ledger, EXIT_LISTING_BUDGET_MS)
  }
  // Asked again: a stop request can arrive while the listing runs.
  if (daemonStops()) {
    ledger.recordDaemonStopped()
  }
  ledger.close()
  await ledger.flush()
}

export function noteLocalIdleDaemonReplaced(): void {
  activeLedger?.noteIdleDaemonReplaced()
}

export function noteLocalPtyLive(ptyId: string): void {
  if (activeLedger?.noteLive(ptyId)) {
    scheduleFlush(activeLedger)
  }
}

// A spawn over a remote connection is not a session of this host.
export function noteLocalPtySpawned(ptyId: string, connectionId: string | null | undefined): void {
  if (!connectionId) {
    noteLocalPtyLive(ptyId)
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

export async function beginLocalPtyLossCheck() {
  return (await ledgerOpening)?.beginLossCheck()
}
