import { expect, it } from 'vitest'
import {
  DEFAULT_SPAWN_ADMISSION_LIMITS,
  type SpawnIntent
} from '../../../shared/terminal/pty/admission/spawn-admission-contract'
import { TerminalSpawnGate, type TerminalSpawnLease } from './terminal-spawn-gate'

function enforcingGate(clock: { now: number }): TerminalSpawnGate {
  return new TerminalSpawnGate({ log: () => {}, mode: 'enforce', now: () => clock.now })
}

function admitNow(
  gate: TerminalSpawnGate,
  clock: { now: number },
  declaredIntent: SpawnIntent
): TerminalSpawnLease {
  const lease = gate.admit({
    clientId: 'window',
    declaredIntent,
    hasAgentSessionClaim: true,
    hasHistorySeed: false,
    deadlineAt: clock.now + 12_000
  })
  if (lease instanceof Promise) {
    throw new Error(`${declaredIntent} was paced instead of admitted`)
  }
  return lease
}

it('reopens every agent lost with its daemon and leaves the live cap to other automatic restores', () => {
  const clock = { now: 0 }
  const gate = enforcingGate(clock)
  for (
    let reopened = 0;
    reopened <= DEFAULT_SPAWN_ADMISSION_LIMITS.maxLiveAutomatic;
    reopened += 1
  ) {
    clock.now += 1_000
    admitNow(gate, clock, 'lost-session-restore').commit(`lost-${reopened}`, true)
  }

  clock.now += 1_000
  expect(admitNow(gate, clock, 'automatic-restore').charge).toBe('automatic')
})
