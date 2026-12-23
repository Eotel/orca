export type ComposerDraftRead = {
  /** UI-only composer text, excluded from `tail`. */
  draft?: string
  /** The TUI painted `draft` as its own suggestion; absent when it may be typed, and on older peers. */
  draftIsSuggestion?: true
}
