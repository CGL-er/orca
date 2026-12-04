export function serve(config: { port: number; grants: BrokerGrant[] }): Promise<{
  origin: string
  grant(profile: BrokerGrant, options?: BrokerGrantOptions): () => void
  unref(): void
  close(): void
}>

type BrokerGrant = {
  tokenSha256: string
  expires: string
  provider: {
    api: 'openai-completions' | 'openai-responses'
    baseUrl: string
    envKey?: string
    model: string
  }
}

type BrokerGrantOptions = {
  authorize?: () => Promise<boolean>
  mcp?: Record<string, () => Promise<{ url: string; headers: Record<string, string> } | null>>
}
