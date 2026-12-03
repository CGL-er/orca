import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isAgentSessionId } from '../../../../shared/agent-session/lifecycle/agent-session-record'

export async function remoteAgentLaunchDirectory(
  stateDirectory: string,
  sessionId: string
): Promise<string> {
  if (!isAgentSessionId(sessionId)) {
    throw new Error('Invalid agent session id')
  }
  const directory = join(stateDirectory, 'remote-agent-cwds', sessionId)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  return directory
}
