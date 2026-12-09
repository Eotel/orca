const sessionsLostWithTheirDaemon = new Set<string>()

export function rememberSessionsLostWithTheirDaemon(ptyIds: Iterable<string>): void {
  for (const ptyId of ptyIds) {
    sessionsLostWithTheirDaemon.add(ptyId)
  }
}

export function wasLostWithItsDaemon(ptyId: string): boolean {
  return sessionsLostWithTheirDaemon.has(ptyId)
}
