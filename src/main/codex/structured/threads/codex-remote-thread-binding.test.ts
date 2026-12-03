import { expect, it } from 'vitest'
import { openCodexThread } from './codex-structured-thread-open'

it('refuses a thread when Codex does not confirm the remote workspace', async () => {
  const methods: string[] = []
  const connection = {
    request: async (method: string) => {
      methods.push(method)
      return method === 'thread/start' ? { thread: { id: 'thread', environments: [] } } : {}
    }
  }
  await expect(
    openCodexThread(
      connection,
      {
        cwd: '/local',
        resumeThreadId: null,
        remoteEnvironment: {
          environmentId: 'remote',
          execServerUrl: 'ws://127.0.0.1:1',
          authBearerToken: 'test',
          cwd: '/remote'
        }
      },
      1000
    )
  ).rejects.toThrow('Codex did not confirm the selected remote workspace')
  expect(methods).toEqual(['environment/add', 'environment/info', 'thread/start'])
})
