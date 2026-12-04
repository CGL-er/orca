import { isCustomProviderModelId } from '../../../shared/agent-session/options/codex-custom-provider'
import type { AgentSessionOptionsResult } from '../../../shared/agent-session/options/protocol/agent-session-options-result'
import { AgentSessionOptionRejectedError } from '../../native-chat/agent-session-wire/options/structured-agent-session-option-error'
import type { OpenCodeCustomProviderBinding } from '../../opencode/model-launch/opencode-custom-provider'
import type { AcpStructuredOptions } from './acp-structured-options'

export function assertAcpCustomProviderModel(options: AcpStructuredOptions, value?: string): void {
  const binding = options.customProvider
  if (value !== undefined && (binding ? value !== binding.model : isCustomProviderModelId(value))) {
    throw new AgentSessionOptionRejectedError('Changing the provider requires a new chat')
  }
  if (binding && options.concreteModelId() !== binding.nativeModel) {
    throw new AgentSessionOptionRejectedError('OpenCode did not confirm the selected custom model')
  }
}

export function projectAcpCustomProviderModel<
  T extends Pick<AgentSessionOptionsResult, 'current' | 'models'>
>(menu: T, binding: OpenCodeCustomProviderBinding | undefined): T {
  if (!binding) {
    return menu
  }
  return {
    ...menu,
    current: {
      ...menu.current,
      model: menu.current.model === binding.nativeModel ? binding.model : undefined
    },
    models: menu.models
      .filter((model) => model.id === binding.nativeModel)
      .map((model) => ({ ...model, id: binding.model }))
  }
}
