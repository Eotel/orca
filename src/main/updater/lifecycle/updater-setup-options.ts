import type { BrowserWindow } from 'electron'
import type { ReleaseChannel } from '../../../shared/updater/release-channel'
import type { AutomaticUpdateMode } from '../../../shared/updater/automatic-update-mode'
import type { TeamUpdatePolicy } from '../releases/updater-release-policy'
import type { UpdateNudgeStore } from '../nudges/update-nudge-campaign'
import type { TeamRestartOptions } from './updater-required-restart'
import type { PreQuitCleanupFailureMode, UpdateInstallMode } from './updater-state'

export type UpdaterSetupOptions = UpdateNudgeStore & {
  getMainWindow?: () => BrowserWindow | null
  getLastUpdateCheckAt?: () => number | null
  onBeforeQuit?: () => void | Promise<void>
  setLastUpdateCheckAt?: (timestamp: number) => void
  getReleaseChannelOverride?: () => ReleaseChannel | null
  getTeamUpdatePolicy?: () => TeamUpdatePolicy | undefined
  onTeamUpdatePolicyChanged?: (listener: () => void) => void
  teamRestart?: TeamRestartOptions
  getUpdateDelayDays?: () => number
  getAutomaticUpdateMode?: () => AutomaticUpdateMode
  getAutomaticUpdates?: () => boolean
  installMode?: UpdateInstallMode
  onBeforeQuitFailure?: PreQuitCleanupFailureMode
}
