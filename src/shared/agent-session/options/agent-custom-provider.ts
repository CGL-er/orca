import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  CustomProviderBaseUrl,
  CustomProviderEnvKey,
  CustomProviderId,
  CustomProviderModels,
  CustomProviderName
} from './custom-provider-fields'
import {
  customProviderModelId,
  validatedCodexProviderUpdate,
  type CodexCustomProvider
} from './codex-custom-provider'

export const AgentCustomProviderSchema = lazyZodSchema(() =>
  z
    .strictObject({
      id: CustomProviderId,
      harness: z.enum(['pi', 'opencode']),
      api: z.enum(['openai-completions', 'openai-responses', 'anthropic-messages']),
      name: CustomProviderName,
      baseUrl: CustomProviderBaseUrl,
      envKey: CustomProviderEnvKey,
      models: CustomProviderModels
    })
    .refine((provider) => {
      try {
        return provider.models.every(
          (model) =>
            customProviderModelId(provider.harness, provider.id, '0'.repeat(64), model).length <=
            256
        )
      } catch {
        return false
      }
    }, 'Model ID is invalid or too long')
)

export type AgentCustomProvider = z.infer<typeof AgentCustomProviderSchema>

export const AgentCustomProvidersSchema = lazyZodSchema(() =>
  z
    .array(AgentCustomProviderSchema)
    .max(100)
    .refine(
      (providers) => new Set(providers.map((provider) => provider.id)).size === providers.length
    )
)

export function validatedProviderUpdates(updates: {
  codexCustomProviders?: CodexCustomProvider[]
  agentCustomProviders?: AgentCustomProvider[]
}) {
  return {
    ...validatedCodexProviderUpdate(updates),
    ...('agentCustomProviders' in updates
      ? { agentCustomProviders: AgentCustomProvidersSchema.parse(updates.agentCustomProviders) }
      : {})
  }
}
