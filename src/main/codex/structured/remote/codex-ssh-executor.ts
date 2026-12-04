import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { ClientChannel } from 'ssh2'
import { quotePosixShell } from '../../../../shared/shell/launch/shell-argument-quoting'
import type { SshConnection } from '../../../ssh/connection/ssh-connection'
import type { RemoteHostPlatform } from '../../../ssh/remote-host/ssh-remote-platform'
import { Ssh2PortForwardProvider } from '../../../ssh/port-forwarding/ssh2-port-forward-provider'
import { SystemSshPortForwardProvider } from '../../../ssh/port-forwarding/system-ssh-port-forward-provider'
import type { StartedPortForward } from '../../../ssh/port-forwarding/ssh-port-forward-provider'

export type CodexSshExecutor = {
  url: string
  token: string
  disconnected: Promise<void>
  close: () => Promise<void>
}

export async function startCodexSshExecutor(
  connection: SshConnection,
  host: RemoteHostPlatform,
  program = 'codex'
): Promise<CodexSshExecutor> {
  if (host.commandDialect !== 'posix') {
    throw new Error('Remote Codex execution is not available on this host platform')
  }
  const token = randomBytes(32).toString('hex')
  const digest = createHash('sha256').update(token).digest('hex')
  const command = `exec 3<&0; ${quotePosixShell(program)} exec-server --listen ws://127.0.0.1:0 --ws-auth capability-token --ws-token-sha256 ${digest} </dev/null & executor_pid=$!; (cat <&3 >/dev/null; kill "$executor_pid" 2>/dev/null) & watcher_pid=$!; wait "$executor_pid"; status=$?; kill "$watcher_pid" 2>/dev/null; wait "$watcher_pid" 2>/dev/null; exit "$status"`
  const channel = await connection.exec(command)
  let ended = false
  channel.once('close', () => {
    ended = true
  })
  channel.on('error', () => {})
  channel.stderr.resume()
  let forward: StartedPortForward | undefined
  try {
    const remotePort = await executorPort(channel)
    const provider = [new Ssh2PortForwardProvider(), new SystemSshPortForwardProvider()].find(
      (item) => item.canHandle(connection)
    )
    if (!provider) {
      throw new Error('SSH port forwarding is unavailable')
    }
    forward = await provider.start(connection, {
      id: randomUUID(),
      connectionId: connection.getTarget().id,
      localHost: '127.0.0.1',
      localPort: 0,
      remoteHost: '127.0.0.1',
      remotePort
    })
    if (ended || channel.destroyed || connection.isDisposed()) {
      throw new Error('Remote Codex executor disconnected during startup')
    }
    const owned = forward
    let forwardClosing: Promise<void> | undefined
    const closeForward = () => (forwardClosing ??= owned.close())
    let closing: Promise<void> | undefined
    const disconnected = new Promise<void>((resolve) => {
      channel.once('close', () => {
        void closeForward().catch(() => {})
        if (!closing) {
          resolve()
        }
      })
    })
    return {
      url: `ws://127.0.0.1:${forward.entry.localPort}`,
      token,
      disconnected,
      close: () =>
        (closing ??= (async () => {
          channel.end()
          await Promise.all([closeForward(), waitForExecutorClose(channel, () => ended)])
        })())
    }
  } catch (error) {
    channel.end()
    try {
      await Promise.all([forward?.close(), waitForExecutorClose(channel, () => ended)])
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Remote Codex executor startup and cleanup failed'
      )
    }
    throw error
  }
}

function waitForExecutorClose(channel: ClientChannel, ended: () => boolean): Promise<void> {
  if (ended()) {
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      channel.off('close', closed)
      channel.close()
      reject(new Error('Remote Codex executor termination could not be confirmed'))
    }, 5000)
    const closed = () => {
      clearTimeout(timer)
      resolve()
    }
    channel.once('close', closed)
    if (ended()) {
      channel.off('close', closed)
      closed()
    }
  })
}

function executorPort(channel: ClientChannel): Promise<number> {
  return new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(
      () => finish(new Error('Remote Codex executor did not become ready')),
      15_000
    )
    const finish = (error?: Error, port?: number) => {
      clearTimeout(timer)
      channel.off('data', data)
      channel.off('close', closed)
      channel.off('error', failed)
      if (error) {
        reject(error)
      } else {
        resolve(port!)
      }
    }
    const failed = (error: Error) => finish(error)
    const closed = () => finish(new Error('Remote Codex executor exited before becoming ready'))
    const data = (chunk: Buffer) => {
      output += chunk.toString('utf8')
      if (output.length > 8192) {
        return finish(new Error('Remote Codex executor returned an invalid endpoint'))
      }
      const newline = output.indexOf('\n')
      if (newline === -1) {
        return
      }
      const match = /^ws:\/\/127\.0\.0\.1:(\d{1,5})\r?$/.exec(output.slice(0, newline))
      const port = Number(match?.[1])
      if (!match || port < 1 || port > 65535) {
        return finish(new Error('Remote Codex executor returned an invalid endpoint'))
      }
      finish(undefined, port)
    }
    channel.on('data', data)
    channel.once('close', closed)
    channel.once('error', failed)
  })
}
