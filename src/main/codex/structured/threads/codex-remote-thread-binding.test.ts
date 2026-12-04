import { expect, it } from 'vitest'
import { openCodexThread } from './codex-structured-thread-open'

const remoteEnvironment = {
  environmentId: 'remote',
  execServerUrl: 'ws://127.0.0.1:1',
  authBearerToken: 'test',
  cwd: '/remote'
}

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
        remoteEnvironment
      },
      1000
    )
  ).rejects.toThrow('Codex did not confirm the selected remote workspace')
  expect(methods).toEqual(['environment/add', 'environment/info', 'thread/start'])
})

it.each([true, false])(
  'confirms the remote binding after resume (applied: %s)',
  async (applied) => {
    const local = { environmentId: 'local', cwd: '/local', runtimeWorkspaceRoots: ['/local'] }
    const calls: [string, Record<string, unknown> | undefined][] = []
    const connection = {
      request: async (method: string, params?: Record<string, unknown>) => {
        calls.push([method, params])
        if (method === 'thread/resume') {
          return { thread: { id: 'saved', environments: [local] } }
        }
        if (method === 'thread/read') {
          const remote = {
            environmentId: 'remote',
            cwd: '/remote',
            runtimeWorkspaceRoots: ['/remote']
          }
          return { thread: { id: 'saved', environments: applied ? [remote] : [local] } }
        }
        return {}
      }
    }
    const opened = openCodexThread(
      connection,
      { cwd: '/local', resumeThreadId: 'saved', remoteEnvironment },
      1000
    )
    await (applied
      ? expect(opened).resolves.toMatchObject({ threadId: 'saved' })
      : expect(opened).rejects.toThrow('Codex did not confirm the selected remote workspace'))
    expect(calls.slice(2)).toEqual([
      ['thread/resume', { threadId: 'saved', cwd: '/local', excludeTurns: true }],
      [
        'thread/settings/update',
        { threadId: 'saved', environments: [{ environmentId: 'remote', cwd: '/remote' }] }
      ],
      ['thread/read', { threadId: 'saved', includeTurns: false }]
    ])
  }
)
