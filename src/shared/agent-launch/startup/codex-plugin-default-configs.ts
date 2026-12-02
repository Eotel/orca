/** Plugins whose MCP servers Codex starts for every conversation; launches opt back in one by one. */
export const CODEX_OPTIONAL_PLUGINS = ['codex-security', 'data-analytics'] as const

export type CodexOptionalPlugin = (typeof CODEX_OPTIONAL_PLUGINS)[number]

export const codexPluginConfig = (plugin: CodexOptionalPlugin, enabled: boolean): string =>
  `plugins.${plugin}@openai-curated-remote.enabled=${enabled}`

// Codex replaces a plugin's enabled=false with its remote install state unless plugins._default is set.
export const CODEX_PLUGIN_DEFAULT_CONFIGS: readonly string[] = [
  'plugins._default.enabled=true',
  ...CODEX_OPTIONAL_PLUGINS.map((plugin) => codexPluginConfig(plugin, false))
]
