export type ComposerDraftRead = {
  /** Composer text excluded from `tail`: what the user typed, or painted text nobody is proven to have typed. */
  draft?: string
  /** The agent painted `draft` as its own suggestion; absent when it may be typed, and on older peers. */
  draftIsSuggestion?: true
}
