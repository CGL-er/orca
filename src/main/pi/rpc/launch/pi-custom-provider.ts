import { createHash } from 'node:crypto'
import {
  AgentCustomProvidersSchema,
  type AgentCustomProvider
} from '../../../../shared/agent-session/options/agent-custom-provider'
import {
  customProviderModelId,
  parseCustomProviderModelId
} from '../../../../shared/agent-session/options/codex-custom-provider'
import { writePiExtensionFile } from './pi-extension-file'

const CHILD_KEY = 'ORCA_PI_CUSTOM_PROVIDER_KEY'

function revision(provider: AgentCustomProvider) {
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

export function customPiModels(value: unknown) {
  return AgentCustomProvidersSchema.parse(value ?? []).flatMap((provider) =>
    provider.models.map((model) => ({
      id: customProviderModelId('pi', provider.id, revision(provider), model),
      label: `${provider.name} → ${model}`,
      isDefault: false,
      efforts: [],
      effortsKnown: false as const
    }))
  )
}

export async function preparePiCustomProvider(input: {
  model?: string
  providers: unknown
  directory: string
  baseEnvironment: () => Promise<NodeJS.ProcessEnv>
}) {
  if (!input.model) {
    return undefined
  }
  const selection = parseCustomProviderModelId(input.model)
  if (!selection) {
    return undefined
  }
  const provider = AgentCustomProvidersSchema.parse(input.providers ?? []).find(
    (candidate) => candidate.id === selection.providerId && selection.agent === candidate.harness
  )
  if (
    !provider ||
    revision(provider) !== selection.revision ||
    !provider.models.includes(selection.modelId)
  ) {
    throw new Error('The selected Pi provider or model changed or was removed; start a new chat')
  }
  const key = (await input.baseEnvironment())[provider.envKey]
  if (!key?.trim()) {
    throw new Error(
      `The selected Pi provider needs environment variable ${provider.envKey} on this host`
    )
  }
  const nativeProvider = `orca-${selection.revision}`
  const config = {
    name: provider.name,
    baseUrl: provider.baseUrl,
    api: provider.api,
    apiKey: `$${CHILD_KEY}`,
    models: provider.models.map((id) => ({
      id,
      name: id,
      reasoning: false,
      input: ['text'],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 128000,
      maxTokens: 8192
    }))
  }
  const source = `export default function (pi) { pi.registerProvider(${JSON.stringify(
    nativeProvider
  )}, ${JSON.stringify(config)}); }\n`
  const extension = await writePiExtensionFile(
    input.directory,
    `${nativeProvider}-${createHash('sha256').update(source).digest('hex')}.ts`,
    source
  )
  return {
    binding: {
      model: input.model,
      nativeProvider,
      nativeModel: selection.modelId,
      baseUrl: provider.baseUrl,
      api: provider.api
    },
    extension,
    env: { [CHILD_KEY]: key }
  }
}

export type PiCustomProviderBinding = NonNullable<
  Awaited<ReturnType<typeof preparePiCustomProvider>>
>['binding']

export function assertPiProviderModel(
  binding: PiCustomProviderBinding,
  model?: { id: string; provider: string; baseUrl?: unknown; api?: unknown } | null
): void {
  if (
    model?.provider !== binding.nativeProvider ||
    model.id !== binding.nativeModel ||
    model.baseUrl !== binding.baseUrl ||
    model.api !== binding.api
  ) {
    throw new Error('Pi did not confirm the selected custom provider, URL and model')
  }
}
