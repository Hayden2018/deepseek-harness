/**
 * Local fork copy (English + Simplified Chinese) for the per-task model selector.
 * Lives under `locales/` so `verify-client-ui-i18n` recognizes it as a locale owner
 * without touching upstream's 8-language `task-manager-locales.ts`.
 */

/** Copy strings used by the Schedule task model and reasoning-effort selectors. */
export interface LocalModelCopy {
  readonly modelLabel: string
  readonly modelDefault: string
  readonly modelLoading: string
  readonly modelUnavailable: string
  readonly modelSearch: string
  readonly modelNoResults: string
  readonly effortLabel: string
  readonly effortDefault: string
  readonly accountProvider: string
}

const en: LocalModelCopy = {
  modelLabel: 'Model',
  modelDefault: 'Default',
  modelLoading: 'Loading models…',
  modelUnavailable: 'Saved (unavailable)',
  modelSearch: 'Search models',
  modelNoResults: 'No matching models',
  effortLabel: 'Reasoning effort',
  effortDefault: 'Default',
  accountProvider: 'DeepSeek',
}

const zh: LocalModelCopy = {
  modelLabel: '模型',
  modelDefault: '默认',
  modelLoading: '正在加载模型…',
  modelUnavailable: '已保存（当前不可用）',
  modelSearch: '搜索模型',
  modelNoResults: '没有匹配的模型',
  effortLabel: '思考深度',
  effortDefault: '默认',
  accountProvider: 'DeepSeek',
}

/**
 * Select English or Simplified Chinese copy from the active locale tag.
 * @param locale - BCP 47 locale tag from `t('time.locale')`.
 * @returns Localized copy dictionary.
 */
export function localModelCopy(locale: string): LocalModelCopy {
  return locale.toLowerCase().startsWith('zh') ? zh : en
}
