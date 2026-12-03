import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const CustomProviderId = lazyZodSchema(() => z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/))
export const CustomProviderModelId = lazyZodSchema(() => z.string().trim().min(1).max(256))
export const CustomProviderName = lazyZodSchema(() => z.string().trim().min(1).max(100))
export const CustomProviderEnvKey = lazyZodSchema(() =>
  z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/)
)
export const CustomProviderBaseUrl = lazyZodSchema(() =>
  z
    .string()
    .max(2048)
    .refine((value) => {
      try {
        const url = new URL(value)
        return (
          (url.protocol === 'https:' || url.protocol === 'http:') &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash
        )
      } catch {
        return false
      }
    }, 'Enter an HTTP or HTTPS URL without credentials, query, or fragment')
)
export const CustomProviderModels = lazyZodSchema(() =>
  z
    .array(CustomProviderModelId)
    .min(1)
    .max(100)
    .refine((models) => new Set(models).size === models.length)
)
