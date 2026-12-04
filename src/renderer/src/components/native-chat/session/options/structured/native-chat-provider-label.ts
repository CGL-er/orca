import { unlistedModelLabel } from '../../../../../../../shared/agent-session/options/model-catalog/model-id-label'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'

const labels = new Map<string, string>()
const key = (host: string | null, model: string) => `${host ?? 'local'}\0${model}`

export function rememberNativeChatProviderLabel(
  host: string | null,
  model: string,
  label: string
): void {
  const id = key(host, model)
  labels.delete(id)
  labels.set(id, label)
  if (labels.size > 100) {
    labels.delete(labels.keys().next().value!)
  }
}

export function withNativeChatProviderLabels(
  host: string | null,
  snapshot: SessionOptionDescriptor[]
): SessionOptionDescriptor[] {
  return snapshot.map((option) => {
    if (option.id !== 'model' || option.kind.type !== 'select') {
      return option
    }
    return {
      ...option,
      kind: {
        ...option.kind,
        choices: option.kind.choices.map((choice) => {
          const saved = labels.get(key(host, choice.value))
          return saved &&
            (choice.label === choice.value ||
              choice.label === unlistedModelLabel('codex', choice.value))
            ? { ...choice, label: saved }
            : choice
        })
      }
    }
  })
}
