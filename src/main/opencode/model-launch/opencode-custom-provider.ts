import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import {
  customProviderHarness,
  isCustomProviderModelId
} from '../../../shared/agent-session/options/codex-custom-provider'
import {
  resolveAgentCustomProvider,
  resolveCustomProviderKey
} from '../../native-chat/agent-model-catalog/agent-custom-provider-models'
import { readOpenCodeInlineConfig } from '../opencode-inline-config'

const PACKAGES = {
  'openai-completions': ['@ai-sdk/openai-compatible', '@opencode/ai/providers/openai-compatible'],
  'openai-responses': ['@ai-sdk/openai', '@opencode/ai/providers/openai-compatible/responses'],
  'anthropic-messages': ['@ai-sdk/anthropic', '@opencode/ai/providers/anthropic-compatible']
} as const

export function selectedOpenCodeCustomProvider(agent: string, model?: string): string | undefined {
  return customProviderHarness(agent) === 'opencode' && model && isCustomProviderModelId(model)
    ? model
    : undefined
}

export function prepareOpenCodeCustomProvider(input: {
  model: string
  providers: unknown
  version: string | null
  env: Record<string, string>
}) {
  const resolved = resolveAgentCustomProvider(input.model, input.providers, 'opencode', 'OpenCode')
  if (!resolved) {
    return undefined
  }
  const { provider, selection } = resolved
  const version = input.version ?? ''
  const v2 = /^2\.\d+\.\d+$/.test(version) && compareAppVersions(version, '2.0.14') >= 0
  const v1 = /^1\.\d+\.\d+$/.test(version) && compareAppVersions(version, '1.18.31') >= 0
  if (!v1 && !v2) {
    throw new Error('OpenCode custom providers require OpenCode 1.18.31+ or 2.0.14+')
  }
  const { modelId } = selection
  const { name, baseUrl, api } = provider
  // OpenCode substitutes these expressions in inline JSON before parsing it.
  if ([name, modelId, baseUrl].some((value) => /\{(?:env|file):|\$\{/.test(value))) {
    throw new Error('OpenCode custom provider names, model IDs and URLs must be literal')
  }
  const inline = readOpenCodeInlineConfig(input.env.OPENCODE_CONFIG_CONTENT)
  if (!inline) {
    throw new Error('OpenCode custom providers require OPENCODE_CONFIG_CONTENT to be a JSON object')
  }
  const field = v2 ? 'providers' : 'provider'
  const existing = inline[field]
  if (
    existing !== undefined &&
    (typeof existing !== 'object' || existing === null || Array.isArray(existing))
  ) {
    throw new Error('OpenCode inline providers must be a JSON object')
  }
  const providerId = `orca-${selection.revision}`
  const nativeModel = `${providerId}/${modelId}`
  const keyEnv = `ORCA_OPENCODE_PROVIDER_${selection.revision.toUpperCase()}`
  const modelConfig = { name, env: [keyEnv], models: { [modelId]: { name: modelId } } }
  const config = v2
    ? { ...modelConfig, package: PACKAGES[api][1], settings: { baseURL: baseUrl } }
    : { ...modelConfig, npm: PACKAGES[api][0], options: { baseURL: baseUrl } }
  return {
    binding: { model: input.model, nativeModel },
    env: {
      [keyEnv]: resolveCustomProviderKey(provider, input.env, 'OpenCode'),
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        ...inline,
        [field]: { ...existing, [providerId]: config },
        enabled_providers: [providerId],
        model: nativeModel,
        small_model: nativeModel
      })
    }
  }
}

export type OpenCodeCustomProviderBinding = NonNullable<
  ReturnType<typeof prepareOpenCodeCustomProvider>
>['binding']

export function applyOpenCodeCustomProvider(
  model: string | undefined,
  providers: (() => unknown) | undefined,
  version: string | null,
  env: Record<string, string>
): OpenCodeCustomProviderBinding | undefined {
  if (!model) {
    return undefined
  }
  const prepared = prepareOpenCodeCustomProvider({ model, providers: providers?.(), version, env })
  Object.assign(env, prepared?.env)
  return prepared?.binding
}
