import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import { defineFixture } from '../../../../component-fixtures/component-fixture'
import { LOCAL_SETTINGS_HOST_SCOPE } from '../../host-scope/settings-host-scope'
import { CodexProvidersSetting } from './CodexProvidersSetting'

export const dialog = defineFixture({
  width: 680,
  render: () => (
    <CodexProvidersSetting
      settings={getDefaultSettings('/tmp/orca-fixture')}
      updateSettings={() => {}}
      hostScope={LOCAL_SETTINGS_HOST_SCOPE}
    />
  ),
  interact: (frame) => {
    frame.querySelector<HTMLButtonElement>('button')?.click()
  }
})
