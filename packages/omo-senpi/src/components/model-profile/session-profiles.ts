import type { OmoConfig, OmoModelProfile } from "@oh-my-opencode/omo-config-core"
import { LATEST_MODEL_BY_FAMILY } from "@oh-my-opencode/model-core/latest-models"
import { mergeModelProfiles } from "./resolve"

type Snapshot = { model: unknown; thinking?: string }
type State = { profiles: Map<string, OmoModelProfile>; baseline?: Snapshot; switching: boolean }
type Ports = {
  sessionId(ctx: unknown): string | undefined
  notify(ctx: unknown): ((message: string, level: "info" | "warning") => void) | undefined
  select(input: {
    eventCtx: unknown
    config: OmoConfig
    profile: string
    ready(): boolean
  }): Promise<string | { model: string; thinking?: string }>
  restore(model: unknown, thinking?: string): Promise<boolean>
}

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/
const SELECTOR = /^[\w.-]+(?:\/[\w./-]+)?(?::(?:none|off|minimal|low|medium|high|xhigh|max))?$/
const RESERVED = new Set(["list", "use", "set", "clear"])
const FAST_PROFILE = {
  display_name: "Fast",
  models: [LATEST_MODEL_BY_FAMILY.gptSolFast, "gpt-6.1-sol-fast"],
} satisfies OmoModelProfile
export type ProfileToolInput = { name: string; models: string[] }

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined
}

function snapshot(ctx: unknown): Snapshot {
  const value = record(ctx)
  return { model: value?.model, thinking: typeof value?.thinkingLevel === "string" ? value.thinkingLevel : undefined }
}

function idle(ctx: unknown): boolean {
  const value = record(ctx)
  return typeof value?.isIdle === "function" && Reflect.apply(value.isIdle, value, []) === true
}

function save(state: State, rawName: string, models: readonly string[]): string | undefined {
  const name = rawName.toLowerCase()
  if (!NAME.test(name) || RESERVED.has(name)) return "Use a non-reserved profile name (letters, numbers, hyphens)."
  if (models.length === 0 || models.length > 16 || models.some((model) => !SELECTOR.test(model))) {
    return "Provide 1 to 16 model selectors, optionally suffixed by :reasoning."
  }
  if (state.profiles.size >= 32 && !state.profiles.has(name)) return "This session already has 32 temporary profiles."
  state.profiles.set(name, { models: [...models] })
  return undefined
}

export function createSessionProfiles(
  load: (ctx: unknown) => OmoConfig,
  ports: Ports,
) {
  let current: { id: string; state: State } | undefined
  function stateFor(ctx: unknown): State | undefined {
    const id = ports.sessionId(ctx)
    if (id === undefined) return undefined
    if (current?.id !== id) current = { id, state: { profiles: new Map(), switching: false } }
    return current.state
  }
  function configFor(ctx: unknown, state: State): OmoConfig {
    const config = load(ctx)
    return { ...config, model_profiles: { fast: FAST_PROFILE, ...config.model_profiles, ...Object.fromEntries(state.profiles) } }
  }
  function notify(ctx: unknown, message: string, warning = false): void {
    ports.notify(ctx)?.(message, warning ? "warning" : "info")
  }
  async function activate(ctx: unknown, state: State, profile: string): Promise<void> {
    if (!idle(ctx) || state.switching) {
      notify(ctx, "Wait for the current turn or profile switch to finish.", true)
      return
    }
    const prior = snapshot(ctx)
    state.switching = true
    try {
      const outcome = await ports.select({
        eventCtx: ctx,
        config: configFor(ctx, state),
        profile,
        ready: () => current?.state === state && idle(ctx),
      })
      if (typeof outcome === "string") {
        notify(ctx, outcome, true)
        return
      }
      state.baseline ??= prior
      notify(ctx, `${profile}: ${outcome.model}${outcome.thinking === undefined ? "" : ` (${outcome.thinking})`}`)
    } finally {
      state.switching = false
    }
  }
  return {
    shutdown() { current = undefined },
    async command(args: string, ctx: unknown) {
      const state = stateFor(ctx)
      if (state === undefined) return notify(ctx, "No session is available.", true)
      const [action = "list", ...rest] = args.trim().split(/\s+/).filter(Boolean)
      if (action === "list" && rest.length === 0) {
        const names = Object.keys(mergeModelProfiles(configFor(ctx, state).model_profiles))
        return notify(ctx, `Profiles: ${names.join(", ")}. Use /profile <name>, /profile set <name> <models...>, or /profile clear.`)
      }
      if (action === "set" && rest[0] !== undefined) {
        const name = rest[0].toLowerCase()
        const error = save(state, name, rest.slice(1))
        if (error !== undefined) return notify(ctx, error, true)
        notify(ctx, `Temporary profile ${name} saved for this session.`)
        return activate(ctx, state, name)
      }
      if (action === "clear" && rest.length === 0) {
        if (!idle(ctx) || state.switching) return notify(ctx, "Wait for the current turn or profile switch to finish.", true)
        state.switching = true
        try {
          const baseline = state.baseline
          if (baseline?.model !== undefined && !(await ports.restore(baseline.model, baseline.thinking))) {
            return notify(ctx, "The previous model could not be restored; temporary profiles were kept.", true)
          }
          delete state.baseline
          state.profiles.clear()
          return notify(ctx, "Temporary profiles cleared.")
        } finally {
          state.switching = false
        }
      }
      const name = action === "use" && rest.length === 1 ? rest[0] : rest.length === 0 && !RESERVED.has(action) ? action : undefined
      if (name === undefined) return notify(ctx, "Use /profile <name>, /profile set <name> <models...>, or /profile clear.", true)
      const known = mergeModelProfiles(configFor(ctx, state).model_profiles)
      return activate(ctx, state, Object.hasOwn(known, name) ? name : name.toLowerCase())
    },
    async input(payload: unknown, ctx: unknown) {
    const input = record(payload)
    if (input?.attribution !== "user" || (input.source !== "interactive" && input.source !== "rpc") ||
        input.chainCount !== undefined || typeof input.text !== "string" ||
        (Array.isArray(input.images) && input.images.length > 0)) return
    const name = input.text.trim().toLowerCase()
    if (!NAME.test(name)) return
    const state = stateFor(ctx)
    if (state === undefined) return
    const known = mergeModelProfiles(configFor(ctx, state).model_profiles)
    if (!Object.hasOwn(known, name)) return
    await activate(ctx, state, name)
    return { action: "handled" }
    },
    create(args: ProfileToolInput, ctx: unknown) {
      const state = stateFor(ctx)
      const error = state === undefined ? "No session is available." : save(state, args.name, args.models)
      if (error !== undefined) throw new Error(error)
      const name = args.name.toLowerCase()
      return { content: [{ type: "text", text: `Temporary profile ${name} saved for this session. Activate with /profile ${name}.` }], details: { name } }
    },
  }
}
