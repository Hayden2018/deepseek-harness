/**
 * Local fork feature: per-task (and optional global default) model enforcement
 * for scheduled deliveries.
 *
 * Kept in a dedicated module so upstream Schedule files carry only minimal
 * single-line hooks.
 * @module @deepseek-ai/dsh-schedule/local-model-selection
 */

import z from '@deepseek-ai/schemastery'
import { z as zod } from 'zod'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent, ModelSelection } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { MessageId, ReasoningEffortId } from '@deepseek-ai/dsh-llm/types'
import type { Session } from '@deepseek-ai/dsh-session'
import { ScheduleInputError } from './domain.ts'
import type { ScheduleModelSelection } from './types.ts'

const nonEmptyTrimmed = zod.string().min(1).refine(value => value.trim() === value, {
  message: 'Expected a non-empty trimmed string',
})

/** Storage schema for a persisted task model selection. */
export const scheduleModelSelectionSchema = zod.object({
  provider: nonEmptyTrimmed,
  model: nonEmptyTrimmed,
  reasoningEffort: nonEmptyTrimmed.exactOptional(),
}).strict()

/** Schemastery schema for the optional global `defaultModel` field on `ScheduleService.Config`. */
export const scheduleModelConfigSchema: z<ScheduleModelSelection | undefined> = (z.object({
  provider: z.string().min(1).required(),
  model: z.string().min(1).required(),
  reasoningEffort: z.string().min(1),
}) as z<ScheduleModelSelection | undefined>).default(undefined)

/**
 * Validate and detach a model selection at the Schedule management or config boundary.
 * @param value - Candidate model selection, null, or undefined.
 * @returns Normalized selection, or undefined when omitted or cleared.
 * @throws ScheduleInputError when provider, model, or reasoningEffort is invalid.
 */
export function normalizeScheduleModelSelection(
  value: ScheduleModelSelection | null | undefined,
): ScheduleModelSelection | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ScheduleInputError('invalid_rule', 'modelSelection must be an object with provider and model.')
  }
  const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
  const model = typeof value.model === 'string' ? value.model.trim() : ''
  if (provider === '' || model === '') {
    throw new ScheduleInputError('invalid_rule', 'modelSelection requires non-empty provider and model.')
  }
  if (value.reasoningEffort !== undefined) {
    if (typeof value.reasoningEffort !== 'string' || value.reasoningEffort.trim() === '') {
      throw new ScheduleInputError('invalid_rule', 'modelSelection.reasoningEffort must be a non-empty string when present.')
    }
    return { provider, model, reasoningEffort: value.reasoningEffort.trim() }
  }
  return { provider, model }
}

/**
 * Compute the stored `modelSelection` object spread for an atomic task edit.
 * @param current - Previously stored selection on the task.
 * @param patch - Patch value: undefined keeps current, null clears, object replaces.
 * @returns An object carrying `modelSelection` when set, or an empty object when unset.
 */
export function patchedModelSelection(
  current: ScheduleModelSelection | undefined,
  patch: ScheduleModelSelection | null | undefined,
): { readonly modelSelection?: ScheduleModelSelection } {
  if (patch === undefined) return current === undefined ? {} : { modelSelection: current }
  const normalized = normalizeScheduleModelSelection(patch)
  return normalized === undefined ? {} : { modelSelection: normalized }
}

/** Convert a wire/storage selection to the Agent runtime selection type. */
function toAgentSelection(selection: ScheduleModelSelection): ModelSelection {
  return {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: brandString<ReasoningEffortId>(selection.reasoningEffort) }),
  }
}

/** Compare two Agent model selections, treating absent reasoningEffort as distinct from an explicit value. */
function sameAgentSelection(left: Readonly<ModelSelection>, right: Readonly<ModelSelection>): boolean {
  return left.provider === right.provider
    && left.model === right.model
    && left.reasoningEffort === right.reasoningEffort
}

interface PendingDeliverySelection {
  readonly selection: ScheduleModelSelection
  readonly restore: boolean
}

interface PendingTurnRestore {
  readonly agent: Agent
  readonly turn: number
  readonly previous: Readonly<ModelSelection>
  readonly forced: Readonly<ModelSelection>
}

/**
 * Applies per-task (or global default) model selection when scheduled messages
 * are delivered and claimed, without disturbing in-flight user turns on reused
 * Sessions.
 */
export class ScheduleModelEnforcer {
  private readonly pending = new Map<MessageId, PendingDeliverySelection>()
  private readonly restoreOnTurnEnd = new Map<Session, PendingTurnRestore>()
  private readonly disposers: (() => void)[]

  /**
   * @param ctx - Host context dispatching Agent inbox and Session turn events.
   * @param defaultModel - Optional fallback selection for tasks that specify none.
   */
  constructor(
    private readonly ctx: Context,
    private readonly defaultModel: ScheduleModelSelection | undefined,
  ) {
    this.disposers = [
      ctx.on('agent/inbox/claimed', ({ agent, message, turn }) => {
        const entry = this.pending.get(message.id)
        if (entry === undefined) return
        this.pending.delete(message.id)
        const target = toAgentSelection(entry.selection)
        const previous = agent.model.current()
        if (entry.restore && previous !== undefined && !sameAgentSelection(previous, target)) {
          this.restoreOnTurnEnd.set(agent.session, { agent, turn, previous, forced: target })
        }
        try {
          agent.model.select(target)
        } catch (error: unknown) {
          this.restoreOnTurnEnd.delete(agent.session)
          this.ctx.logger.warn(`schedule: could not select model for Session "${agent.id}": ${String(error)}`)
        }
      }),
      ctx.on('agent/inbox/discarded', ({ message }) => {
        this.pending.delete(message.id)
      }),
      ctx.on('session/event', (session, event) => {
        if (event.type !== 'turn/end') return
        const entry = this.restoreOnTurnEnd.get(session)
        if (entry === undefined || entry.turn !== event.data.turn) return
        this.restoreOnTurnEnd.delete(session)
        const current = entry.agent.model.current()
        if (current !== undefined && sameAgentSelection(current, entry.forced)) {
          try {
            entry.agent.model.select(entry.previous)
          } catch (error: unknown) {
            this.ctx.logger.warn(`schedule: could not restore previous model for Session "${session.id}": ${String(error)}`)
          }
        }
      }),
      ctx.on('agent/disposed', ({ agent }) => {
        this.restoreOnTurnEnd.delete(agent.session)
      }),
    ]
  }

  /**
   * Resolve the effective model selection for one task.
   * @param task - Task record with optional per-task selection.
   * @returns The task's explicit selection, else the configured global default, else undefined.
   */
  effectiveFor(task: { readonly modelSelection?: ScheduleModelSelection | undefined }): ScheduleModelSelection | undefined {
    return task.modelSelection ?? this.defaultModel
  }

  /**
   * Stable batch grouping key so due recurring tasks targeting the same Session
   * with different models are delivered separately instead of merged into one batch.
   * @param task - Candidate task.
   * @returns Empty string when no model override applies, otherwise a canonical key.
   */
  batchKey(task: { readonly modelSelection?: ScheduleModelSelection | undefined }): string {
    const selection = this.effectiveFor(task)
    if (selection === undefined) return ''
    return JSON.stringify([selection.provider, selection.model, selection.reasoningEffort ?? null])
  }

  /**
   * Prepare model enforcement right before `agent.followup(message)` is called.
   *
   * Fresh or idle non-reused Sessions (`new` / `new_once`) apply the selection
   * immediately so it flushes durably with the reminder message; every delivery
   * is also armed by `messageId` for `agent/inbox/claimed` so busy Sessions are
   * never hijacked mid-turn and existing `session` targets restore their prior
   * model after the scheduled turn ends.
   * @param agent - Target live Agent.
   * @param messageId - Identity of the scheduled message being enqueued.
   * @param selection - Effective model selection, or undefined when none applies.
   * @param existingSession - Whether the target is an existing `session` target whose previous model should be restored.
   */
  prepareDelivery(
    agent: Agent,
    messageId: MessageId,
    selection: ScheduleModelSelection | undefined,
    existingSession: boolean,
  ): void {
    if (selection === undefined) return
    if (!existingSession && agent.status === 'idle') {
      agent.model.select(toAgentSelection(selection))
    }
    this.pending.set(messageId, { selection, restore: existingSession })
  }

  /**
   * Re-arm model enforcement for an outstanding message recovered after restart.
   * @param messageId - Identity of the still-queued reminder message.
   * @param selection - Effective model selection, or undefined when none applies.
   * @param existingSession - Whether the target is an existing `session` target.
   */
  armRecovery(
    messageId: MessageId,
    selection: ScheduleModelSelection | undefined,
    existingSession: boolean,
  ): void {
    if (selection === undefined) return
    this.pending.set(messageId, { selection, restore: existingSession })
  }

  /**
   * Remove a pending delivery entry if enqueueing threw before entering the inbox.
   * @param messageId - Identity of the aborted message.
   */
  cancelDelivery(messageId: MessageId): void {
    this.pending.delete(messageId)
  }

  /** Detach all listeners and release retained tracking maps. */
  dispose(): void {
    for (const dispose of this.disposers) dispose()
    this.pending.clear()
    this.restoreOnTurnEnd.clear()
  }
}
