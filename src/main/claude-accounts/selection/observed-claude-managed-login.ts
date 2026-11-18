import type {
  ClaudeManagedAccount,
  ClaudeManagedAccountSummary
} from '../../../shared/agent-accounts/managed-account-types'
import {
  getManagedAccountDisplayName,
  type ManagedAccountDisplayNames
} from '../../../shared/agent-accounts/managed-account-display-names'
import { isSameClaudeLogin, type ClaudeFolderLogin } from '../sign-in/claude-account-folder'

export function observedClaudeManagedLogin(
  accounts: ClaudeManagedAccount[],
  account: ClaudeManagedAccount,
  login: ClaudeFolderLogin
): ClaudeManagedAccount[] | null {
  if (
    account.email === login.email &&
    account.organizationUuid === login.organizationUuid &&
    account.organizationName === login.organizationName
  ) {
    return null
  }
  return accounts.map((entry) =>
    entry.id === account.id ? { ...entry, ...login, updatedAt: Date.now() } : entry
  )
}

export function savedClaudeManagedAccountSummary(
  account: ClaudeManagedAccount,
  names: ManagedAccountDisplayNames | undefined
): ClaudeManagedAccountSummary {
  const displayName = getManagedAccountDisplayName(names, 'claude', account.id)
  return {
    id: account.id,
    email: account.email,
    ...(displayName ? { displayName } : {}),
    managedAuthRuntime: account.managedAuthRuntime ?? 'host',
    wslDistro: account.wslDistro ?? null,
    authMethod: account.authMethod ?? 'unknown',
    organizationUuid: account.organizationUuid ?? null,
    organizationName: account.organizationName ?? null,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastAuthenticatedAt: account.lastAuthenticatedAt
  }
}

/** A folder's login as the account list shows it, naming the saved login it replaced. */
export function summarizeClaudeFolderLogin(
  saved: Pick<ClaudeManagedAccountSummary, 'email' | 'organizationUuid' | 'organizationName'>,
  login: ClaudeFolderLogin
): Pick<
  ClaudeManagedAccountSummary,
  'email' | 'organizationUuid' | 'organizationName' | 'addedAs'
> {
  return {
    ...login,
    ...(isSameClaudeLogin(saved, login)
      ? {}
      : { addedAs: { email: saved.email, organizationName: saved.organizationName ?? null } })
  }
}
