import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { loopbackOrigin, protocols, serviceName, tokenDigest } from './connection.mjs'

const REQUEST_HEADERS = [
  'accept',
  'content-type',
  'mcp-session-id',
  'mcp-protocol-version',
  'last-event-id'
]
const RESPONSE_HEADERS = ['content-type', 'mcp-session-id', 'mcp-protocol-version', 'retry-after']
const MAX_REQUEST_BYTES = 16 * 1024 * 1024

function endpoint(baseUrl, suffix = '') {
  const url = new URL(baseUrl)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Upstreams require HTTP or HTTPS URLs without embedded credentials.')
  }
  if (suffix) {
    url.pathname = url.pathname.replace(/\/$/, '') + suffix
  }
  return url.href
}

function upstreamHeaders(envKey) {
  if (envKey === undefined) {
    return {}
  }
  if (!/^[A-Z_][A-Z0-9_]*$/i.test(envKey) || !process.env[envKey]) {
    throw new Error('A configured credential environment variable is missing.')
  }
  return { authorization: `Bearer ${process.env[envKey]}` }
}

function compileGrant(profile) {
  if (!/^[a-f0-9]{64}$/.test(profile.tokenSha256)) {
    throw new Error('A profile must contain the SHA-256 digest of its connection token.')
  }
  const until = Date.parse(profile.expires)
  if (!Number.isFinite(until)) {
    throw new Error('Set a grant expiry in ISO 8601 format.')
  }
  const routes = new Map()
  const model = profile.provider
  const suffix = Object.hasOwn(protocols, model?.api) && protocols[model.api]
  if (!suffix || typeof model.model !== 'string' || !model.model) {
    throw new Error('Choose a model and a supported OpenAI API protocol.')
  }
  routes.set(`/v1${suffix}`, {
    url: endpoint(model.baseUrl, suffix),
    headers: upstreamHeaders(model.envKey),
    methods: ['POST'],
    model: model.model
  })
  for (const [name, server] of Object.entries(profile.mcp ?? {})) {
    routes.set(`/mcp/${serviceName(name)}`, {
      url: endpoint(server.url),
      headers: upstreamHeaders(server.envKey),
      methods: ['GET', 'POST', 'DELETE']
    })
  }
  return {
    routes,
    until,
    active: 0,
    connection: { model: model.model, api: model.api, mcp: Object.keys(profile.mcp ?? {}) }
  }
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_REQUEST_BYTES) {
      throw new Error('Request body exceeds the size limit.')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function copyHeaders(headers, names) {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = headers instanceof Headers ? headers.get(name) : headers[name]
      return typeof value === 'string' ? [[name, value]] : []
    })
  )
}

async function forward(req, res, route) {
  const body = req.method === 'POST' ? await readBody(req) : undefined
  if (route.model) {
    let input
    try {
      input = JSON.parse(body)
    } catch {
      res.writeHead(400).end()
      return
    }
    if (input?.model !== route.model) {
      res.writeHead(403).end()
      return
    }
  }
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  const upstream = await fetch(route.url, {
    method: req.method,
    headers: { ...copyHeaders(req.headers, REQUEST_HEADERS), ...route.headers },
    body,
    redirect: 'error',
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10 * 60_000)])
  })
  res.writeHead(upstream.status, copyHeaders(upstream.headers, RESPONSE_HEADERS))
  res.flushHeaders()
  if (upstream.body) {
    await pipeline(Readable.fromWeb(upstream.body), res)
  } else {
    res.end()
  }
}

export async function serve(config) {
  const origin = loopbackOrigin(config.port)
  const grants = new Map()
  for (const profile of config.grants) {
    if (grants.has(profile.tokenSha256)) {
      throw new Error('Each grant needs its own connection token.')
    }
    grants.set(profile.tokenSha256, compileGrant(profile))
  }
  async function handle(req, res) {
    const match = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? '')
    const grant = match && grants.get(tokenDigest(match[1]))
    if (!grant || grant.until <= Date.now()) {
      res.writeHead(403).end()
      return
    }
    if (req.method === 'GET' && req.url === '/connection') {
      res
        .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(grant.connection))
      return
    }
    const route = grant.routes.get(req.url)
    if (!route?.methods.includes(req.method)) {
      res.writeHead(404).end()
      return
    }
    if (grant.active >= 8) {
      res.writeHead(429).end()
      return
    }
    grant.active += 1
    try {
      await forward(req, res, route)
    } finally {
      grant.active -= 1
    }
  }
  const server = createServer({ requestTimeout: 30_000 }, (req, res) => {
    void handle(req, res).catch(() => {
      if (res.headersSent) {
        res.destroy()
      } else {
        res.writeHead(502).end()
      }
    })
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(config.port, '127.0.0.1', resolve)
  })
  process.stderr.write(`Remote workspace services listening at ${origin}\n`)
}
