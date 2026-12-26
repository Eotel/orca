import { expect, it } from 'vitest'
import { HeadlessEmulator } from '../../../daemon/emulation/headless-emulator'
import { projectTerminalVisibleLines } from '../../../daemon/emulation/terminal-screen-projection'
import { readTerminalComposerTypedText } from '#shared/terminal/input/terminal-composer-draft'
import type { RuntimeTerminalProjection } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import { buildVisibleSnapshotReadFallback } from '../output/tail/terminal-tail-read'

const FRAME = '─'.repeat(80)

async function projectVisible(data: string) {
  const emulator = new HeadlessEmulator({ cols: 80, rows: 8 })
  try {
    await emulator.write(data)
    return projectTerminalVisibleLines(emulator)
  } finally {
    emulator.dispose()
  }
}

it('omits a dim prompt suggestion that the user has not typed', async () => {
  const projection = await projectVisible(
    `${FRAME}\r\n❯ \x1b[2mproceed with the release\r\n  and close the pull request\x1b[22m\x1b[1A\x1b[3G`
  )
  expect(projection.draft).toBeUndefined()
  expect(projection.lines.join('\n')).not.toContain('proceed with the release')
})

it('keeps Claude side art and status text out of an empty or multiline draft', async () => {
  const footer = `${'─'.repeat(64)}     -+-\r\n  当前会话上下文${' '.repeat(51)}(o o)`
  const empty = await projectVisible(`${FRAME}\r\n❯ \x1b7\r\n${footer}\x1b8`)
  expect(empty.draft).toBeUndefined()
  const draft = await projectVisible(`${FRAME}\r\n❯ first\x1b7\r\n  second\r\n${footer}\x1b8`)
  expect(draft.draft).toBe('first\nsecond')
})

it('keeps typed text when the caret sits on a dim completion', async () => {
  const projection = await projectVisible(
    `\x1b[?25l${FRAME}\r\n❯ /mo\x1b7\x1b[7md\x1b[27m\x1b[2mel\x1b[22m\r\n${FRAME}\x1b8`
  )
  expect(projection.draft).toBe('/mo')
})

it('reads a dim suggestion as empty after full-screen Claude loses focus', async () => {
  const emulator = new HeadlessEmulator({ cols: 80, rows: 8 })
  try {
    await emulator.write(
      `\x1b[?1049h\x1b[?1004h\x1b[?25l\x1b[H${FRAME}\r\n❯ \x1b7\x1b[2mrun the tests again\x1b[0m\r\n${FRAME}\x1b8`
    )
    expect(readTerminalComposerTypedText(emulator.getCursorLineContext())).toBe('')
  } finally {
    emulator.dispose()
  }
})

function readDraft(projection: RuntimeTerminalProjection) {
  const { draft, draftIsSuggestion } = buildVisibleSnapshotReadFallback(
    { handle: 'term', status: 'running', tail: [], truncated: false, nextCursor: null },
    projection,
    undefined
  )
  return { draft, draftIsSuggestion }
}

it.each([
  ['a dim suggestion', '\x1b7\x1b[2mfix all\x1b[m\x1b8', 'fix all', true],
  ['typed text', 'fix all', 'fix all', undefined],
  ['typed spaces before a suggestion', '  \x1b7\x1b[2mfix all\x1b[m\x1b8', 'fix all', undefined],
  ['typed text with the cursor moved home', '\x1b7fix all\x1b8', 'fix all', undefined],
  ['a typed command with a hint', '/model \x1b7\x1b[2m[model]\x1b[m\x1b8', '/model', undefined]
])('a terminal read tells whether %s may be typed over', async (_name, painted, draft, flag) => {
  const projection = await projectVisible(`${FRAME}\r\n❯\u00a0${painted}`)
  expect(readDraft(projection)).toEqual({ draft, draftIsSuggestion: flag })
})

it('never calls typed text below a dim first line a suggestion', async () => {
  const projection = await projectVisible(
    `${FRAME}\r\n❯\u00a0\x1b7\x1b[2mdim\x1b[m\r\n  typed\x1b8`
  )
  const read = readDraft(projection)
  expect(read.draft).toContain('typed')
  expect(read.draftIsSuggestion).toBeUndefined()
})

it('keeps the suggestion mark of a fork 1.4.321 daemon and leaves older drafts unmarked', () => {
  const older = { lines: ['❯'], draft: 'fix all' }
  expect(readDraft({ ...older, draftIsSuggestion: true }).draftIsSuggestion).toBe(true)
  expect(readDraft(older)).toEqual({ draft: 'fix all', draftIsSuggestion: undefined })
})
