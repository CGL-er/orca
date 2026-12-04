import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  CustomProviderId,
  CustomProviderModelId,
  CustomProviderName,
  CustomProviderBaseUrl,
  CustomProviderEnvKey,
  CustomProviderModels
} from './custom-provider-fields'

export const CodexCustomProviderSchema = lazyZodSchema(() =>
  z
    .strictObject({
      id: CustomProviderId,
      harness: z.literal('codex'),
      name: CustomProviderName,
      baseUrl: CustomProviderBaseUrl,
      envKey: CustomProviderEnvKey,
      models: CustomProviderModels
    })
    .refine(
      (provider) =>
        provider.models.every(
          (model) =>
            `orca-provider:${encodeURIComponent(provider.id)}:${'0'.repeat(64)}:${encodeURIComponent(model)}`
              .length <= 256
        ),
      'Model ID is too long'
    )
)

export type CodexCustomProvider = z.infer<typeof CodexCustomProviderSchema>

export const CodexCustomProvidersSchema = lazyZodSchema(() =>
  z
    .array(CodexCustomProviderSchema)
    .max(100)
    .refine(
      (providers) => new Set(providers.map((provider) => provider.id)).size === providers.length
    )
)

const PREFIX = 'orca-provider:'
const AGENT_PREFIX = 'orca-agent-provider:'

export function isCustomProviderModelId(value: string): boolean {
  return isCodexProviderModelId(value) || value.startsWith(AGENT_PREFIX)
}

export function customProviderHarness(agent: string): 'codex' | 'pi' | 'opencode' | undefined {
  switch (agent) {
    case 'codex':
    case 'pi':
    case 'opencode':
      return agent
    case 'opencode2':
      return 'opencode'
    default:
      return undefined
  }
}

export function customProviderMatchesAgent(value: string, agent: string): boolean {
  try {
    const selection = parseCustomProviderModelId(value)
    return selection === null || selection.agent === customProviderHarness(agent)
  } catch {
    return false
  }
}

export function customProviderChangeRequiresNewChat(current: string | undefined, next: string) {
  const from = current ? parseCustomProviderModelId(current) : null
  const to = parseCustomProviderModelId(next)
  return (
    (from?.providerId ?? null) !== (to?.providerId ?? null) ||
    (from?.revision ?? null) !== (to?.revision ?? null) ||
    (from?.agent ?? null) !== (to?.agent ?? null) ||
    (from !== null && from.agent !== 'codex' && current !== next)
  )
}

export function customProviderModelId(agent: string, id: string, revision: string, model: string) {
  return `${AGENT_PREFIX + agent}:${codexProviderModelId(id, revision, model).slice(PREFIX.length)}`
}

export function parseCustomProviderModelId(value: string) {
  if (value.startsWith(AGENT_PREFIX)) {
    const start = AGENT_PREFIX.length
    const end = value.indexOf(':', start)
    const selection = parseCodexProviderModelId(PREFIX + value.slice(end + 1))
    if (end <= start || !selection) {
      throw new Error('Invalid custom provider model selection')
    }
    return { ...selection, agent: value.slice(start, end) }
  }
  const selection = parseCodexProviderModelId(value)
  return selection ? { ...selection, agent: 'codex' } : null
}

export function validatedCodexProviderUpdate(updates: {
  codexCustomProviders?: CodexCustomProvider[]
}) {
  return 'codexCustomProviders' in updates
    ? { codexCustomProviders: CodexCustomProvidersSchema.parse(updates.codexCustomProviders) }
    : {}
}

export function isCodexProviderModelId(value: string): boolean {
  return value.startsWith(PREFIX)
}

export function codexProviderModelId(
  providerId: string,
  revision: string,
  modelId: string
): string {
  if (!/^[a-f0-9]{64}$/.test(revision)) {
    throw new Error('Invalid provider revision')
  }
  return `${PREFIX}${encodeURIComponent(CustomProviderId.parse(providerId))}:${revision}:${encodeURIComponent(CustomProviderModelId.parse(modelId))}`
}

export function parseCodexProviderModelId(
  value: string
): { providerId: string; revision: string; modelId: string } | null {
  if (!value.startsWith(PREFIX)) {
    return null
  }
  const parts = value.slice(PREFIX.length).split(':')
  if (parts.length !== 3 || !/^[a-f0-9]{64}$/.test(parts[1] ?? '')) {
    throw new Error('Invalid custom provider model selection')
  }
  try {
    return {
      providerId: CustomProviderId.parse(decodeURIComponent(parts[0] ?? '')),
      revision: parts[1] ?? '',
      modelId: CustomProviderModelId.parse(decodeURIComponent(parts[2] ?? ''))
    }
  } catch {
    throw new Error('Invalid custom provider model selection')
  }
}
