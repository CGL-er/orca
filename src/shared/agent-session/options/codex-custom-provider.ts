import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const ProviderId = lazyZodSchema(() => z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/))
const ModelId = lazyZodSchema(() => z.string().trim().min(1).max(256))

export const CodexCustomProviderSchema = lazyZodSchema(() =>
  z
    .strictObject({
      id: ProviderId,
      harness: z.literal('codex'),
      name: z.string().trim().min(1).max(100),
      baseUrl: z
        .string()
        .max(2048)
        .refine((value) => {
          try {
            const url = new URL(value)
            return (
              (url.protocol === 'https:' || url.protocol === 'http:') &&
              !url.username &&
              !url.password &&
              !url.search &&
              !url.hash
            )
          } catch {
            return false
          }
        }, 'Enter an HTTP or HTTPS URL without credentials, query, or fragment'),
      envKey: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/),
      models: z
        .array(ModelId)
        .min(1)
        .max(100)
        .refine((models) => new Set(models).size === models.length)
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
  return `${PREFIX}${encodeURIComponent(ProviderId.parse(providerId))}:${revision}:${encodeURIComponent(ModelId.parse(modelId))}`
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
      providerId: ProviderId.parse(decodeURIComponent(parts[0] ?? '')),
      revision: parts[1] ?? '',
      modelId: ModelId.parse(decodeURIComponent(parts[2] ?? ''))
    }
  } catch {
    throw new Error('Invalid custom provider model selection')
  }
}
