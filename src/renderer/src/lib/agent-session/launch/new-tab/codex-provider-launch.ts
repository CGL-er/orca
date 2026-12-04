import { isCustomProviderModelId } from '../../../../../../shared/agent-session/options/codex-custom-provider'
import type { LaunchAgentInNewTabArgs } from './launch-agent-in-new-tab-args'
import { refuseAgentTabLaunch } from './launch-agent-tab-refusal'

export function refuseCustomCodexLaunch(
  args: LaunchAgentInNewTabArgs,
  notify: () => void,
  notifyFailure: boolean
) {
  return refuseAgentTabLaunch(args, 'Custom providers require native chat.', notify, notifyFailure)
}

export function hasCustomCodexLaunch(args: LaunchAgentInNewTabArgs): boolean {
  return [args.chatSessionOptions?.model, args.sessionOptions?.model].some(
    (model) => typeof model === 'string' && isCustomProviderModelId(model)
  )
}

export function codexProviderHostDeclined() {
  return { opened: false, refusal: 'This host does not support custom Codex providers.' }
}

export const codexProviderLaunch = {
  has: hasCustomCodexLaunch,
  refuse: refuseCustomCodexLaunch,
  declined: codexProviderHostDeclined
}
