import { createHash } from 'node:crypto'
import {
  resolveAgentCustomProvider,
  resolveCustomProviderKey
} from '../../../native-chat/agent-model-catalog/agent-custom-provider-models'
import { writePiExtensionFile } from './pi-extension-file'

const CHILD_KEY = 'ORCA_PI_CUSTOM_PROVIDER_KEY'

export async function preparePiCustomProvider(input: {
  model?: string
  providers: unknown
  directory: string
  baseEnvironment: () => Promise<NodeJS.ProcessEnv>
}) {
  if (!input.model) {
    return undefined
  }
  const resolved = resolveAgentCustomProvider(input.model, input.providers, 'pi', 'Pi')
  if (!resolved) {
    return undefined
  }
  const { provider, selection } = resolved
  const key = resolveCustomProviderKey(provider, await input.baseEnvironment(), 'Pi')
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
