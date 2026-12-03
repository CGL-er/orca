import type { StructuredAgentSessionAcquireInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { CodexStructuredLaunch } from '../session-lifecycle/codex-structured-session-state'

export function applyCodexAcquisitionModel(
  launch: CodexStructuredLaunch,
  options: StructuredAgentSessionAcquireInput['options']
): CodexStructuredLaunch {
  if (options === undefined) {
    return launch
  }
  const { model: _savedNextModel, ...settings } = launch
  return { ...settings, ...(options.model ? { model: options.model } : {}) }
}
