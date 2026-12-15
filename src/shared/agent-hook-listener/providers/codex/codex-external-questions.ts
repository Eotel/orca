import {
  AGENT_STATUS_TOOL_INPUT_MAX_LENGTH,
  normalizeOptionalField
} from '../../../agent-status/contracts/agent-status-field-normalization'
import type { CodexLeadTurnState } from '../../main-agent-turn-state'
import { readString } from '../../tool-input-preview'

export function updateExternalQuestion(
  lead: CodexLeadTurnState | undefined,
  eventName: unknown,
  payload: Record<string, unknown>
): boolean {
  if (eventName !== 'OrcaQuestion' && eventName !== 'OrcaQuestionResolved') {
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

export function externalQuestionFields(lead: CodexLeadTurnState | undefined) {
  const question = lead?.externalQuestions?.values().next().value
  if (!question || !lead) {
    return undefined
  }
  return {
    state: 'waiting',
    workingMode: undefined,
    toolName: undefined,
    toolInput: question,
    interactivePrompt: JSON.stringify({ questions: [{ question }] }),
    mainAgent: { state: 'waiting', stateStartedAt: lead.stateStartedAt }
  }
}
