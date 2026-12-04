import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

export async function readConfig(path) {
  const value = JSON.parse(await readFile(path, 'utf8'))
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Expected an object in the configuration file.')
  }
  return value
}

export function loopbackOrigin(port) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Choose a loopback port between 1024 and 65535.')
  }
  return `http://127.0.0.1:${port}`
}

export function tokenDigest(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function serviceName(name) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) {
    throw new Error('Service names must use letters, digits, underscores, or hyphens.')
  }
  return name
}

export const protocols = {
  'openai-responses': '/responses',
  'openai-completions': '/chat/completions'
}
