import { describe, expect, it } from 'vitest'
import { CodexCustomProviderSchema } from '../../../../shared/agent-session/options/codex-custom-provider'
import {
  boundCodexModel,
  customCodexModels,
  resolveCustomCodexModel
} from './codex-custom-provider-routing'
import { openCodexThread } from '../threads/codex-structured-thread-open'

const provider = {
  id: 'local',
  harness: 'codex' as const,
  name: 'Local',
  baseUrl: 'http://127.0.0.1:8080/v1',
  envKey: 'FIXTURE_KEY',
  models: ['model/a']
}

describe('custom Codex provider boundary', () => {
  it('binds a model to its provider revision and refuses a changed endpoint or another provider', () => {
    const selected = customCodexModels([provider])[0]!.id
    const resolved = resolveCustomCodexModel(selected, [provider])!
    expect(resolved.threadConfig).toEqual({
      'model_providers.orca_local': {
        name: 'Local',
        base_url: 'http://127.0.0.1:8080/v1',
        env_key: 'FIXTURE_KEY',
        wire_api: 'responses'
      }
    })
    expect(boundCodexModel(selected, { selection: selected, models: provider.models })).toBe(
      'model/a'
    )
    expect(() =>
      resolveCustomCodexModel(selected, [{ ...provider, baseUrl: 'https://other.example/v1' }])
    ).toThrow()
    expect(() =>
      boundCodexModel('gpt-5', { selection: selected, models: provider.models })
    ).toThrow()
    expect(() => boundCodexModel(selected)).toThrow()
    expect(
      CodexCustomProviderSchema.safeParse({
        ...provider,
        baseUrl: 'https://user:secret@example.com/v1'
      }).success
    ).toBe(false)
    expect(
      CodexCustomProviderSchema.safeParse({ ...provider, envKey: 'secret=value' }).success
    ).toBe(false)
  })

  it('refuses a thread if Codex does not confirm the requested provider', async () => {
    const request = async () => ({ thread: { id: 'thread-1' }, modelProvider: 'openai' })
    await expect(
      openCodexThread(
        { request },
        { cwd: '/tmp', resumeThreadId: null, modelProvider: 'orca_local', model: 'model/a' },
        null
      )
    ).rejects.toThrow('did not confirm')
  })
})
