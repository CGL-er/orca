import { expect, it } from 'vitest'
import { parseStartOptions } from './worker-earlier-work'

it('keeps the remote identity for a follow-up and refuses a partial binding', () => {
  const workspaceBinding = {
    hostId: 'runtime:gpu',
    peerFingerprint: 'peer',
    instanceId: 'instance'
  }
  expect(
    parseStartOptions(JSON.stringify({ agent: 'codex', workspaceServer: 'gpu', workspaceBinding }))
  ).toMatchObject({
    agent: 'codex',
    workspaceServer: 'gpu',
    workspaceBinding
  })
  expect(() =>
    parseStartOptions(JSON.stringify({ agent: 'codex', workspaceServer: 'gpu' }))
  ).toThrow('remote workspace binding is incomplete')
  expect(parseStartOptions(JSON.stringify({ agent: 'codex' }))).toMatchObject({ agent: 'codex' })
})
