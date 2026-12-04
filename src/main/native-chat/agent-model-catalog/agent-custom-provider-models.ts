import { createHash } from 'node:crypto'
import {
  AgentCustomProvidersSchema,
  type AgentCustomProvider
} from '../../../shared/agent-session/options/agent-custom-provider'
import {
  customProviderHarness,
  customProviderModelId,
  parseCustomProviderModelId
} from '../../../shared/agent-session/options/codex-custom-provider'

function revision(provider: AgentCustomProvider): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        provider.harness,
        provider.id,
        provider.baseUrl,
        provider.envKey,
        provider.api
      ])
    )
    .digest('hex')
}

export function customAgentModels(agent: string, value: unknown) {
  const harness = customProviderHarness(agent)
  if (harness !== 'pi' && harness !== 'opencode') {
    return []
  }
  return AgentCustomProvidersSchema.parse(value ?? [])
    .filter((provider) => provider.harness === harness)
    .flatMap((provider) => {
      const routeRevision = revision(provider)
      return provider.models.map((model) => ({
        id: customProviderModelId(harness, provider.id, routeRevision, model),
        label: `${provider.name} → ${model}`,
        isDefault: false,
        efforts: [],
        effortsKnown: false as const
      }))
    })
}

export function resolveAgentCustomProvider(
  model: string | undefined,
  providers: unknown,
  harness: AgentCustomProvider['harness'],
  agentLabel: string
) {
  const selection = model ? parseCustomProviderModelId(model) : null
  if (!selection) {
    return undefined
  }
  const provider = AgentCustomProvidersSchema.parse(providers ?? []).find(
    (candidate) => candidate.id === selection.providerId && candidate.harness === harness
  )
  if (
    selection.agent !== harness ||
    !provider ||
    revision(provider) !== selection.revision ||
    !provider.models.includes(selection.modelId)
  ) {
    throw new Error(
      `The selected ${agentLabel} provider or model changed or was removed; start a new chat`
    )
  }
  return { provider, selection }
}

export function resolveCustomProviderKey(
  provider: AgentCustomProvider,
  env: NodeJS.ProcessEnv,
  agentLabel: string
): string {
  const key = env[provider.envKey]
  if (!key?.trim()) {
    throw new Error(
      `The selected ${agentLabel} provider needs environment variable ${provider.envKey} on this host`
    )
  }
  return key
}
