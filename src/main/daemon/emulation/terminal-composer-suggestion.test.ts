import { Terminal } from '@xterm/headless'
import { expect, it } from 'vitest'
import { detectTerminalComposerDraft } from '../../../shared/terminal/input/terminal-composer-draft'
import { readTerminalCursorLineContext } from '../../../shared/terminal/input/terminal-cursor-line-context'

it.each([
  ['a dim suggestion', '\x1b7\x1b[2mfix all of them\x1b[m\x1b8', 'fix all of them', true],
  ['typed text', 'fix all of them', 'fix all of them', undefined],
  [
    'typed spaces before a dim suggestion',
    '  \x1b7\x1b[2mfix all of them\x1b[m\x1b8',
    'fix all of them',
    undefined
  ],
  [
    'typed text with the cursor moved home',
    '\x1b7fix all of them\x1b8',
    'fix all of them',
    undefined
  ],
  [
    'a typed command with a hint',
    '/model \x1b7\x1b[2m[model]\x1b[m\x1b8',
    '/model [model]',
    undefined
  ],
  [
    'typed text below a dim first line',
    '\x1b7\x1b[2mdim\x1b[m\r\n  typed\x1b8',
    'dim\ntyped',
    undefined
  ]
])('tells whether %s is a suggestion', async (_name, painted, text, suggestion) => {
  const terminal = new Terminal({ cols: 60, rows: 8, allowProposedApi: true })
  await new Promise<void>((done) => terminal.write(`${'─'.repeat(60)}\r\n❯\u00a0${painted}`, done))

  const draft = detectTerminalComposerDraft(readTerminalCursorLineContext(terminal, 16))

  expect(draft?.text).toBe(text)
  expect(draft?.suggestion).toBe(suggestion)
  terminal.dispose()
})
