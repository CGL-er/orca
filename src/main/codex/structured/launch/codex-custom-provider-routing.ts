import { createHash } from 'node:crypto'
import {
  CodexCustomProvidersSchema,
  codexProviderModelId,
  parseCodexProviderModelId,
  type CodexCustomProvider
} from '../../../../shared/agent-session/options/codex-custom-provider'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'

function revision(provider: CodexCustomProvider): string {
  return createHash('sha256')
    .update(JSON.stringify([provider.id, provider.baseUrl, provider.envKey]))
    .digest('hex')
}

export function customCodexModels(value: unknown): AgentSessionModelOption[] {
  return CodexCustomProvidersSchema.parse(value ?? []).flatMap((provider) =>
    provider.models.map((model) => ({
      id: codexProviderModelId(provider.id, revision(provider), model),
      label: `${provider.name} → ${model}`,
      isDefault: false,
      efforts: [],
      effortsKnown: false as const
    }))
  )
}

export function resolveCustomCodexModel(value: string | undefined, providers: unknown) {
  if (!value) {
    return null
  }
  const selection = parseCodexProviderModelId(value)
  if (!selection) {
    return null
  }
  const provider = CodexCustomProvidersSchema.parse(providers ?? []).find(
    (entry) => entry.id === selection.providerId
  )
  if (
    !provider ||
    revision(provider) !== selection.revision ||
    !provider.models.includes(selection.modelId)
  ) {
    throw new Error('The selected Codex provider or model changed or was removed; start a new chat')
  }
  const modelProvider = `orca_${provider.id}`
  return {
    selection,
    provider,
    modelProvider,
    threadConfig: {
      [`model_providers.${modelProvider}`]: {
        name: provider.name,
        base_url: provider.baseUrl,
        env_key: provider.envKey,
        wire_api: 'responses'
      }
    }
  }
}

export function boundCodexModel(
  value: string,
  binding?: { selection: string; models: readonly string[] }
): string {
  const selected = parseCodexProviderModelId(value)
  const bound = binding ? parseCodexProviderModelId(binding.selection) : null
  if (!selected && !bound) {
    return value
  }
  if (
    !selected ||
    !bound ||
    selected.providerId !== bound.providerId ||
    selected.revision !== bound.revision ||
    !binding?.models.includes(selected.modelId)
  ) {
    throw new Error('Changing the Codex provider requires a new chat')
  }
  return selected.modelId
}

export function customProviderBinding(launch: {
  customModelSelection?: string
  customProviderModels?: string[]
  customProvider?: CodexCustomProvider
}) {
  return launch.customModelSelection && launch.customProviderModels
    ? {
        ...(launch.customProvider ? { customProvider: launch.customProvider } : {}),
        customProviderBinding: {
          selection: launch.customModelSelection,
          models: launch.customProviderModels
        }
      }
    : {}
}

export function acquiredCodexModel(
  launch: { model?: string; customModelSelection?: string },
  options: Readonly<Record<string, string>> | undefined
) {
  if (!options) {
    return launch.model
  }
  const selected = options.model
  if (
    (launch.customModelSelection || (selected && parseCodexProviderModelId(selected))) &&
    selected !== launch.customModelSelection
  ) {
    throw new Error('Codex provider selection changed while starting; start a new chat')
  }
  return launch.customModelSelection ? launch.model : selected
}
