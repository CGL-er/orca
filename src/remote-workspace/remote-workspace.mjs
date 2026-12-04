#!/usr/bin/env node
import { randomBytes } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { loopbackOrigin, protocols, readConfig, serviceName, tokenDigest } from './connection.mjs'
import { serve } from './service-broker.mjs'

const [command, file, ...args] = process.argv.slice(2)

async function run(config, [separator, executable, ...argv]) {
  if (separator !== '--' || !executable) {
    throw new Error('Specify the program after --.')
  }
  const origin = loopbackOrigin(config.port)
  if (!/^[a-f0-9]{64}$/.test(config.token)) {
    throw new Error('The connection needs a token.')
  }
  const response = await fetch(`${origin}/connection`, {
    headers: { authorization: `Bearer ${config.token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(5000)
  }).catch(() => undefined)
  if (!response?.ok) {
    throw new Error('The forwarded Mini services rejected the connection or did not respond.')
  }
  const { model, api, mcp: names } = await response.json()
  if (typeof model !== 'string' || !Object.hasOwn(protocols, api) || !Array.isArray(names)) {
    throw new Error('The Mini services returned an invalid configuration.')
  }
  const noProxy = [process.env.NO_PROXY, process.env.no_proxy, '127.0.0.1']
    .filter(Boolean)
    .join(',')
  const mcp = Object.fromEntries(names.map((name) => [serviceName(name), `${origin}/mcp/${name}`]))
  const { ORCA_WORKER_RELAY_PORT: _port, ...env } = process.env
  process.execve(executable, [executable, ...argv], {
    ...env,
    NO_PROXY: noProxy,
    no_proxy: noProxy,
    ORCA_WORKER_API_KEY: config.token,
    ORCA_WORKER_OPENAI_BASE_URL: `${origin}/v1`,
    ORCA_WORKER_MODEL: model,
    ORCA_WORKER_MODEL_API: api,
    ORCA_WORKER_MCP_URLS: JSON.stringify(mcp)
  })
}

try {
  if (command === 'serve' && file) {
    const broker = await serve(await readConfig(file))
    process.stderr.write(`Remote workspace services listening at ${broker.origin}\n`)
  } else if (command === 'run' && file) {
    await run(await readConfig(file), args)
  } else if (command === 'run-env') {
    await run(
      { port: Number(process.env.ORCA_WORKER_RELAY_PORT), token: process.env.ORCA_WORKER_API_KEY },
      [file, ...args]
    )
  } else if (command === 'token' && file) {
    const token = randomBytes(32).toString('hex')
    await writeFile(file, `${JSON.stringify({ token })}\n`, { mode: 0o600, flag: 'wx' })
    process.stdout.write(`${tokenDigest(token)}\n`)
  } else {
    process.stderr.write(
      'Usage: remote-workspace.mjs serve <mini.json> | token <connection.json> | run <connection.json> -- <absolute program> [args...] | run-env -- <absolute program> [args...]\n'
    )
    process.exitCode = 2
  }
} catch (error) {
  process.stderr.write(
    error instanceof SyntaxError ? 'Invalid JSON configuration.\n' : `${error.message}\n`
  )
  process.exitCode = 1
}
