/** Plugins whose MCP servers Codex starts for every conversation; launches opt back in one by one. */
export const CODEX_OPTIONAL_PLUGINS = ['codex-security', 'data-analytics'] as const

export type CodexOptionalPlugin = (typeof CODEX_OPTIONAL_PLUGINS)[number]

const pluginConfig = (plugin: CodexOptionalPlugin, enabled: boolean): string =>
  `plugins.${plugin}@openai-curated-remote.enabled=${enabled}`

// Codex replaces a plugin's enabled=false with its remote install state unless plugins._default is set.
export const CODEX_PLUGIN_DEFAULT_CONFIGS: readonly string[] = [
  'plugins._default.enabled=true',
  ...CODEX_OPTIONAL_PLUGINS.map((plugin) => pluginConfig(plugin, false))
]

const CODEX_PLUGIN_OPT_IN_CONFIGS: readonly string[] = CODEX_OPTIONAL_PLUGINS.map((plugin) =>
  pluginConfig(plugin, true)
)

/** The extra-arguments option a terminal launch uses to turn one plugin back on. */
export const CODEX_PLUGIN_OPT_IN_EXTRA_ARG_OPTION = {
  kind: 'repeatable',
  aliases: ['-c', '--config'],
  valuePrefix: 'plugins.',
  values: CODEX_PLUGIN_OPT_IN_CONFIGS,
  omitFromPlaceholder: true
} as const

export function isCodexOptionalPlugin(value: string): value is CodexOptionalPlugin {
  return CODEX_OPTIONAL_PLUGINS.some((plugin) => plugin === value)
}

/** Place before the user's args: a later -c for the same key wins. */
export function codexPluginDefaultArgs(): string[] {
  return CODEX_PLUGIN_DEFAULT_CONFIGS.flatMap((config) => ['-c', config])
}

function optInArgs(enabled: ReadonlySet<string>): string[] {
  return CODEX_PLUGIN_OPT_IN_CONFIGS.flatMap((config) =>
    enabled.has(config) ? ['-c', config] : []
  )
}

/** A Codex launch's opt-ins: chat launch args recorded on the session, or terminal extra arguments. */
export function codexPluginLaunchOptIns(intent: {
  agent: string
  codexPlugins?: readonly CodexOptionalPlugin[]
}): { launchArgs: string[]; extraAgentArgs: string } | null {
  const picked =
    intent.agent === 'codex'
      ? (intent.codexPlugins ?? []).map((plugin) => pluginConfig(plugin, true))
      : []
  const launchArgs = optInArgs(new Set(picked))
  return launchArgs.length > 0 ? { launchArgs, extraAgentArgs: launchArgs.join(' ') } : null
}

/** Orca's plugin defaults, then the user's args, then the opt-ins the chat recorded at creation. */
export function withCodexPluginDefaults(
  userArgs: readonly string[],
  recordedLaunchArgs: readonly string[] | undefined
): string[] {
  const recorded = new Set(recordedLaunchArgs ?? [])
  return [...codexPluginDefaultArgs(), ...userArgs, ...optInArgs(recorded)]
}

/** A launch-args resolver wrapped by `withCodexPluginDefaults`. */
export function withCodexPlugins(
  resolve: () => Promise<string[]> | string[],
  recordedLaunchArgs: readonly string[] | undefined
): () => Promise<string[]> {
  return async () => withCodexPluginDefaults(await resolve(), recordedLaunchArgs)
}

/** A plugin enabled toggle names no path, so it never ties a shared server to a folder. */
export function isCodexPluginEnabledConfig(value: string): boolean {
  return /^plugins\.[A-Za-z0-9_.@-]+\.enabled=(?:true|false)$/.test(value)
}
