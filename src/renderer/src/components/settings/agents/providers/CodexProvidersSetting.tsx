import { useState } from 'react'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import {
  CodexCustomProviderSchema,
  type CodexCustomProvider
} from '../../../../../../shared/agent-session/options/codex-custom-provider'
import {
  AgentCustomProviderSchema,
  type AgentCustomProvider
} from '../../../../../../shared/agent-session/options/agent-custom-provider'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type { SettingsHostScope } from '../../host-scope/settings-host-scope'
import { useHostSetting, useSettingsHostLabel } from '../../host-scope/use-host-setting'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { SettingsRow } from '../../form-controls/SettingsFormControls'

type Provider = CodexCustomProvider | AgentCustomProvider

export function CodexProvidersSetting({
  settings,
  updateSettings,
  hostScope
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  hostScope: SettingsHostScope
}): React.JSX.Element {
  const t = useTranslate()
  const host = useSettingsHostLabel(hostScope.target)
  const { setting, update } = useHostSetting({
    owner: hostScope.target,
    settingKey: 'codexCustomProviders',
    localSettings: settings,
    updateLocalSettings: updateSettings,
    updateFailedMessage: t(
      'settings.agents.providers.updateFailed',
      'Could not update providers on {{host}}.',
      { host }
    )
  })
  const agent = useHostSetting({
    owner: hostScope.target,
    settingKey: 'agentCustomProviders',
    localSettings: settings,
    updateLocalSettings: updateSettings,
    updateFailedMessage: t(
      'settings.agents.providers.updateFailed',
      'Could not update providers on {{host}}.',
      { host }
    )
  })
  const [editing, setEditing] = useState<Provider | 'new' | null>(null)
  const codexProviders = setting.state === 'ready' ? setting.value : []
  const agentProviders = agent.setting.state === 'ready' ? agent.setting.value : []
  const providers = [...codexProviders, ...agentProviders]
  return (
    <>
      <SettingsGroup
        title={t('settings.agents.providers.title', 'Providers')}
        description={t(
          'settings.agents.providers.description',
          'Providers belong to {{host}}. Credentials are read from that host’s environment.',
          { host }
        )}
        action={
          <Button
            variant="outline"
            size="sm"
            disabled={setting.state !== 'ready' || !hostScope.available}
            onClick={() => setEditing('new')}
          >
            {t('settings.agents.providers.add', 'Add provider')}
          </Button>
        }
      >
        {setting.state === 'unsupported' ? (
          <p className="py-3 text-xs text-muted-foreground">
            {t(
              'settings.agents.providers.unsupported',
              'Update Orca on this host to manage providers.'
            )}
          </p>
        ) : null}
        {setting.state === 'ready' && providers.length === 0 ? (
          <p className="py-3 text-xs text-muted-foreground">
            {t(
              'settings.agents.providers.empty',
              'No custom providers. Agents use their existing configuration by default.'
            )}
          </p>
        ) : null}
        {providers.map((provider) => (
          <SettingsRow
            key={`${provider.harness}:${provider.id}`}
            label={provider.name}
            description={t('settings.agents.providers.providerDescription', '{{url}} · {{agent}}', {
              url: provider.baseUrl,
              agent:
                provider.harness === 'codex'
                  ? t('settings.agents.providers.codex', 'Codex')
                  : provider.harness === 'pi'
                    ? t('settings.agents.providers.pi', 'Pi')
                    : t('settings.agents.providers.opencode', 'OpenCode')
            })}
            control={
              <Button variant="outline" size="sm" onClick={() => setEditing(provider)}>
                {t('settings.agents.providers.edit', 'Edit')}
              </Button>
            }
          />
        ))}
      </SettingsGroup>
      {editing ? (
        <CodexProviderDialog
          key={editing === 'new' ? 'new' : editing.id}
          provider={editing === 'new' ? null : editing}
          supportsAgentProviders={agent.setting.state === 'ready'}
          onClose={() => setEditing(null)}
          onSave={async (provider) => {
            await (provider.harness !== 'codex'
              ? agent.update([
                  ...agentProviders.filter((item) => item.id !== provider.id),
                  provider
                ])
              : update([...codexProviders.filter((item) => item.id !== provider.id), provider]))
            setEditing(null)
          }}
          onRemove={async (provider) => {
            await (provider.harness !== 'codex'
              ? agent.update(agentProviders.filter((item) => item.id !== provider.id))
              : update(codexProviders.filter((item) => item.id !== provider.id)))
            setEditing(null)
          }}
        />
      ) : null}
    </>
  )
}

function CodexProviderDialog({
  provider,
  supportsAgentProviders,
  onClose,
  onSave,
  onRemove
}: {
  provider: Provider | null
  supportsAgentProviders: boolean
  onClose: () => void
  onSave: (provider: Provider) => Promise<void>
  onRemove: (provider: Provider) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [harness, setHarness] = useState(provider?.harness ?? 'codex')
  const [api, setApi] = useState<string>(
    provider && provider.harness !== 'codex' ? provider.api : 'openai-completions'
  )
  const [name, setName] = useState(provider?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '')
  const [envKey, setEnvKey] = useState(provider?.envKey ?? '')
  const [models, setModels] = useState(provider?.models.join('\n') ?? '')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [removing, setRemoving] = useState(false)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const config = {
      id: provider?.id ?? createNonSecureContextUuid(),
      harness,
      name,
      baseUrl,
      envKey,
      models: models
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    }
    const parsed =
      harness !== 'codex'
        ? AgentCustomProviderSchema.safeParse({ ...config, api })
        : CodexCustomProviderSchema.safeParse(config)
    if (!parsed.success) {
      setError(
        t(
          'settings.agents.providers.invalid',
          'Enter a name, an HTTP or HTTPS URL without credentials, an environment variable name, and at least one unique model ID.'
        )
      )
      return
    }
    setPending(true)
    await onSave(parsed.data).finally(() => setPending(false))
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) {
          onClose()
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {provider
              ? t('settings.agents.providers.editTitle', 'Edit provider')
              : t('settings.agents.providers.addTitle', 'Add provider')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'settings.agents.providers.dialogDescription',
              'Set the key in the execution host’s environment; enter its variable name here, not the key.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(event) => void submit(event)}>
          {supportsAgentProviders && !provider ? (
            <div className="space-y-2">
              <Label htmlFor="custom-provider-agent">
                {t('settings.agents.providers.agent', 'Agent')}
              </Label>
              <Select
                value={harness}
                onValueChange={(value) =>
                  setHarness(value === 'pi' || value === 'opencode' ? value : 'codex')
                }
                disabled={pending}
              >
                <SelectTrigger id="custom-provider-agent">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="codex">
                    {t('settings.agents.providers.codex', 'Codex')}
                  </SelectItem>
                  <SelectItem value="pi">{t('settings.agents.providers.pi', 'Pi')}</SelectItem>
                  <SelectItem value="opencode">
                    {t('settings.agents.providers.opencode', 'OpenCode')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {harness !== 'codex' ? (
            <div className="space-y-2">
              <Label htmlFor="custom-provider-api">
                {t('settings.agents.providers.api', 'API protocol')}
              </Label>
              <Select value={api} onValueChange={setApi} disabled={pending}>
                <SelectTrigger id="custom-provider-api">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="openai-completions">
                    {t('settings.agents.providers.openaiCompletions', 'OpenAI Chat Completions')}
                  </SelectItem>
                  <SelectItem value="openai-responses">
                    {t('settings.agents.providers.openaiResponses', 'OpenAI Responses')}
                  </SelectItem>
                  <SelectItem value="anthropic-messages">
                    {t('settings.agents.providers.anthropicMessages', 'Anthropic Messages')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="codex-provider-name">
              {t('settings.agents.providers.name', 'Name')}
            </Label>
            <Input
              id="codex-provider-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={pending}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="codex-provider-url">
              {t('settings.agents.providers.url', 'Base URL')}
            </Label>
            <Input
              id="codex-provider-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              disabled={pending}
              spellCheck={false}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="codex-provider-env">
              {t('settings.agents.providers.env', 'Credential environment variable')}
            </Label>
            <Input
              id="codex-provider-env"
              value={envKey}
              onChange={(event) => setEnvKey(event.target.value)}
              disabled={pending}
              spellCheck={false}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="codex-provider-models">
              {t('settings.agents.providers.models', 'Model IDs, one per line')}
            </Label>
            <Textarea
              id="codex-provider-models"
              value={models}
              onChange={(event) => setModels(event.target.value)}
              disabled={pending}
              spellCheck={false}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            {provider ? (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  if (removing) {
                    setPending(true)
                    void onRemove(provider).finally(() => setPending(false))
                  } else {
                    setRemoving(true)
                  }
                }}
              >
                {removing
                  ? t('settings.agents.providers.confirmRemove', 'Confirm removal')
                  : t('settings.agents.providers.remove', 'Remove')}
              </Button>
            ) : null}
            <Button type="submit" disabled={pending}>
              {t('settings.agents.providers.save', 'Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
