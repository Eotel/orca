import {
  AGENT_STATUS_TOOL_INPUT_MAX_LENGTH,
  normalizeOptionalField
} from '../../../agent-status/contracts/agent-status-field-normalization'
import { ORCA_ACTIVE_QUESTION } from '../../../agent-status/lifecycle/agent-works-behind-question'
import type { HookListenerState } from '../../listener-state'
import type { CodexLeadTurnState } from '../../main-agent-turn-state'
import { readString } from '../../tool-input-preview'

export function updateExternalQuestion(
  lead: CodexLeadTurnState | undefined,
  eventName: unknown,
  payload: Record<string, unknown>
): boolean {
  if (eventName !== ORCA_ACTIVE_QUESTION && eventName !== 'OrcaQuestionResolved') {
    return false
  }
  const id = readString(payload, 'question_id')
  if (!lead?.sessionId || lead.sessionId !== payload.session_id || !id || payload.agent_id) {
    return false
  }
  if (eventName === 'OrcaQuestionResolved') {
    return lead.externalQuestions?.delete(id) ?? false
  }
  const question = normalizeOptionalField(
    readString(payload, 'question')?.split(/[\r\n]/, 1)[0],
    AGENT_STATUS_TOOL_INPUT_MAX_LENGTH
  )
  if (!question || lead.state === 'done') {
    return false
  }
  lead.externalQuestions ??= new Map()
  lead.externalQuestions.set(id, question)
  return true
}

export function externalQuestionFields(
  state: HookListenerState,
  paneKey: string,
  working: boolean
) {
  const lead = state.codexLeadStateByPaneKey.get(paneKey)
  if (!lead?.externalQuestions) {
    return undefined
  }
  const waiting = {
    state: 'waiting',
    workingMode: undefined,
    mainAgent: { state: 'waiting', stateStartedAt: lead.stateStartedAt }
  }
  const approval = state.codexAsyncQuestionsByPaneKey.get(paneKey)?.approvals.at(-1)
  if (lead.state !== 'done' && approval) {
    return { ...waiting, ...approval.shown }
  }
  const question = lead.externalQuestions.values().next().value
  if (!question) {
    return undefined
  }
  return {
    ...waiting,
    toolName: working ? ORCA_ACTIVE_QUESTION : undefined,
    toolInput: question,
    interactivePrompt: JSON.stringify({ questions: [{ question }] })
  }
}
