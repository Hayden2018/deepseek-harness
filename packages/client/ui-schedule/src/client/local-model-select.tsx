/**
 * Local fork feature: per-task model and reasoning-effort selector inside the
 * Automation tasks editor (`TaskEditorFields`).
 *
 * Kept in a dedicated module so upstream `ui-schedule` files carry only minimal
 * hook lines.
 */

import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ModelCatalog, ModelCatalogModel, ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ScheduleModelSelection } from '@deepseek-ai/dsh-schedule/client'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import { RuleSelectRow } from './RuleSelectRow.tsx'
import type { TaskMenuEntry } from './TaskMenu.tsx'
import { localModelCopy } from './locales/local-model-select.ts'
import css from './TaskManagerPage.module.css'
import localCss from './local-model-select.module.css'

/** Stable opaque menu item id for one provider/model route. */
function routeId(provider: string, model: string): string {
  return JSON.stringify([provider, model])
}

/**
 * Compare two optional Schedule model selections for exact equality.
 * @param left - First selection.
 * @param right - Second selection.
 * @returns Whether both name the same provider, model, and reasoning effort.
 */
export function sameScheduleModel(
  left: ScheduleModelSelection | undefined,
  right: ScheduleModelSelection | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right
  return left.provider === right.provider
    && left.model === right.model
    && left.reasoningEffort === right.reasoningEffort
}

/**
 * Produce the optional `modelSelection` patch member when the draft differs from the baseline.
 * @param draft - Current draft model selection.
 * @param seeded - Baseline task model selection.
 * @returns Patch fragment: empty when unchanged, `null` when cleared, or the replacement selection.
 */
export function modelSelectionPatch(
  draft: ScheduleModelSelection | undefined,
  seeded: ScheduleModelSelection | undefined,
): { readonly modelSelection?: ScheduleModelSelection | null } {
  if (sameScheduleModel(draft, seeded)) return {}
  return { modelSelection: draft ?? null }
}

type ModelsRemoteNamespace = ClientContext['remote']['models']
type OptionalRemoteModelsContext = {
  get(name: 'remote.models'): ModelsRemoteNamespace | undefined
}

/**
 * Load the Host's current model catalog through the optional `remote.models` service.
 * @param ctx - Browser plugin context.
 * @returns The loaded model catalog, or undefined when unavailable or failed.
 */
export async function loadScheduleModelCatalog(ctx: ClientContext): Promise<ModelCatalog | undefined> {
  try {
    // Read `'remote.models'` directly from the service store so accessing `.models` on
    // `ctx.remote` does not require adding `'remote.models'` to `ui-schedule`'s inject list.
    const modelsRemote = (ctx as OptionalRemoteModelsContext).get('remote.models')
    if (modelsRemote === undefined) return undefined
    const result = await modelsRemote.catalog()
    return result.ok ? result.value : undefined
  } catch (_error: unknown) {
    // A rejected catalog read falls back gracefully without breaking the task editor.
    return undefined
  }
}

interface IndexedModel {
  readonly id: string
  readonly provider: string
  readonly providerLabel: string
  readonly model: ModelCatalogModel
}

/** Resolve the display name of a provider group. */
function providerName(group: ModelProviderGroup, accountLabel: string): string {
  return group.id === 'deepseek-account' ? accountLabel : group.name
}

/**
 * Render the optional Model and Reasoning effort rows inside `TaskEditorFields`.
 * @param props.value - Current task model override, or undefined for default.
 * @param props.disabled - Whether form inputs are disabled.
 * @param props.loadModelCatalog - Optional loader supplied by Host actions.
 * @param props.onChange - Callback invoked when model or reasoning effort changes.
 * @param props.t - Task-manager locale translator (reads `time.locale`).
 * @returns Model selector row, plus Reasoning effort row when applicable.
 */
export function ScheduleModelRows({ value, disabled, loadModelCatalog, onChange, t }: {
  readonly value: ScheduleModelSelection | undefined
  readonly disabled: boolean
  readonly loadModelCatalog?: (() => Promise<ModelCatalog | undefined>) | undefined
  readonly onChange: (value: ScheduleModelSelection | undefined) => void
  readonly t: PropsLocale<'schedule.manager'>['t']
}): ReactNode {
  const copy = localModelCopy(t('time.locale'))
  const id = useId()
  const [catalog, setCatalog] = useState<ModelCatalog | undefined>(undefined)
  const [loaded, setLoaded] = useState(loadModelCatalog === undefined)
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (loadModelCatalog === undefined) {
      setLoaded(true)
      return
    }
    let active = true
    setLoaded(false)
    void loadModelCatalog().then(
      (result) => {
        if (!active) return
        setCatalog(result)
        setLoaded(true)
      },
      () => {
        if (!active) return
        setLoaded(true)
      },
    )
    return () => { active = false }
  }, [loadModelCatalog])

  const indexed = useMemo<IndexedModel[]>(() => {
    if (catalog === undefined) return []
    const rows: IndexedModel[] = []
    for (const group of catalog.groups) {
      const label = providerName(group, copy.accountProvider)
      for (const model of group.models) {
        rows.push({ id: routeId(group.id, model.id), provider: group.id, providerLabel: label, model })
      }
    }
    return rows
  }, [catalog, copy.accountProvider])

  const byId = useMemo(() => new Map(indexed.map(item => [item.id, item])), [indexed])
  const searchIndex = useMemo(
    () => new TextSearchIndex(indexed, item => ({ fuzzy: [item.model.name, item.model.id, item.providerLabel, item.provider] })),
    [indexed],
  )

  const clearQuery = useCallback((): void => { setQuery('') }, [])
  const selectModel = useCallback((nextId: string): void => {
    setQuery('')
    if (nextId === '') {
      onChange(undefined)
      return
    }
    const found = byId.get(nextId)
    if (found === undefined) return
    const nextEfforts = found.model.reasoning?.efforts ?? []
    const keepEffort = value?.reasoningEffort !== undefined
      && nextEfforts.some(effort => effort.id === value.reasoningEffort)
    onChange({
      provider: found.provider,
      model: found.model.id,
      ...(keepEffort ? { reasoningEffort: value.reasoningEffort } : {}),
    })
  }, [byId, onChange, value?.reasoningEffort])
  const selectEffort = useCallback((nextEffort: string): void => {
    if (value === undefined) return
    onChange({
      provider: value.provider,
      model: value.model,
      ...(nextEffort === '' ? {} : { reasoningEffort: nextEffort }),
    })
  }, [onChange, value])

  if (loadModelCatalog === undefined && value === undefined) return null

  const selectedRouteId = value === undefined ? '' : routeId(value.provider, value.model)
  const matched = value === undefined ? undefined : byId.get(selectedRouteId)
  const currentModelLabel = value === undefined
    ? copy.modelDefault
    : matched !== undefined
      ? matched.model.name
      : `${value.provider}/${value.model}`

  const searching = query.trim() !== ''
  const visible = searching ? searchIndex.search(query) : indexed

  const modelItems: TaskMenuEntry[] = []
  if (!searching) {
    modelItems.push({ id: '', label: copy.modelDefault })
  }
  if (!searching && value !== undefined && matched === undefined && loaded) {
    modelItems.push({ type: 'separator', id: `${id}-saved-sep` })
    modelItems.push({ type: 'label', id: `${id}-saved-label`, text: copy.modelUnavailable })
    modelItems.push({ id: selectedRouteId, label: `${value.provider}/${value.model}` })
  }
  if (!loaded && indexed.length === 0) {
    modelItems.push({ type: 'separator', id: `${id}-loading-sep` })
    modelItems.push({ id: `${id}-loading`, label: copy.modelLoading, disabled: true })
  } else {
    let lastProvider: string | undefined
    for (const [index, item] of visible.entries()) {
      if (item.provider !== lastProvider) {
        if (modelItems.length > 0) {
          modelItems.push({ type: 'separator', id: `${id}-sep-${index}-${item.provider}` })
        }
        modelItems.push({ type: 'label', id: `${id}-grp-${index}-${item.provider}`, text: item.providerLabel })
        lastProvider = item.provider
      }
      modelItems.push({ id: item.id, label: item.model.name })
    }
  }
  if (modelItems.length === 0) {
    modelItems.push({ id: `${id}-empty`, label: copy.modelNoResults, disabled: true })
  }

  const efforts = matched?.model.reasoning?.efforts ?? []
  const showEffort = value !== undefined && (efforts.length > 0 || value.reasoningEffort !== undefined)
  const effortValue = value?.reasoningEffort ?? ''
  const matchedEffort = efforts.find(item => item.id === value?.reasoningEffort)
  const currentEffortLabel = value?.reasoningEffort === undefined
    ? copy.effortDefault
    : matchedEffort?.name ?? value.reasoningEffort

  const effortItems: TaskMenuEntry[] = [
    { id: '', label: copy.effortDefault },
    ...efforts.map(item => ({ id: item.id, label: item.name })),
    ...(value?.reasoningEffort !== undefined && matchedEffort === undefined
      ? [{ id: value.reasoningEffort, label: value.reasoningEffort }]
      : []),
  ]

  return <>
    <RuleSelectRow
      label={copy.modelLabel}
      value={selectedRouteId}
      current={currentModelLabel}
      disabled={disabled}
      listClassName={localCss.modelMenu}
      onDismiss={clearQuery}
      items={modelItems}
      header={indexed.length > 8
        ? <input
          className={css.zoneSearch}
          type="search"
          value={query}
          data-menu-field=""
          placeholder={copy.modelSearch}
          aria-label={copy.modelSearch}
          onChange={(event) => { setQuery(event.target.value) }}
        />
        : undefined}
      onChange={selectModel}
    />
    {showEffort && <RuleSelectRow
      label={copy.effortLabel}
      value={effortValue}
      current={currentEffortLabel}
      disabled={disabled}
      items={effortItems}
      onChange={selectEffort}
    />}
  </>
}
