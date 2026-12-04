import { acquiredCodexModel } from '../launch/codex-custom-provider-routing'
import type { StructuredAgentSessionAcquireInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { launchPreparationFailure } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import type {
  CodexStructuredLaunch,
  CodexStructuredSessionAdapterDeps
} from '../session-lifecycle/codex-structured-session-state'

export async function resolveCodexAcquisitionLaunch(
  deps: CodexStructuredSessionAdapterDeps,
  input: StructuredAgentSessionAcquireInput
): Promise<CodexStructuredLaunch> {
  const launch = await deps
    .resolveLaunch({
      identity: input.identity,
      spawnToken: input.spawnToken,
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {})
    })
    .catch((error: unknown) => {
      throw launchPreparationFailure(error)
    })
  return applyCodexAcquisitionModel(launch, input.options)
}

export function applyCodexAcquisitionModel(
  launch: CodexStructuredLaunch,
  options: StructuredAgentSessionAcquireInput['options']
): CodexStructuredLaunch {
  const { model: _savedNextModel, ...settings } = launch
  const model = acquiredCodexModel(launch, options)
  return { ...settings, ...(model ? { model } : {}) }
}
