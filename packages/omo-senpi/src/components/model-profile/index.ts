import { Type } from "typebox"

import type { OmoSenpiComponent } from "../../extension/types"
import { registerProjectModelProfileRpc, type ProjectModelProfileSession } from "./project-model-profile-rpc"
import type { ModelProfileComponentOptions } from "./runtime"
import type { ProfileToolInput } from "./session-profiles"

export * from "./outcome-types"

const parameters = Type.Object({
  name: Type.String({ description: "Temporary profile name (letters, numbers, and hyphens)" }),
  models: Type.Array(Type.String({
    description: "Ordered candidates: provider/model or model-id, optionally suffixed by :reasoning",
  }), { minItems: 1, maxItems: 16 }),
})

export function createModelProfileComponent(options: ModelProfileComponentOptions = {}): OmoSenpiComponent {
  return {
    name: "model-profile",
    register(pi, ctx) {
      let rpcSession: ProjectModelProfileSession | undefined
      registerProjectModelProfileRpc(pi, () => rpcSession)
      let runtime: Promise<ReturnType<typeof import("#omo-model-profile-runtime")["createModelProfileRuntime"]>> | undefined
      const load = () => runtime ??= import("#omo-model-profile-runtime").then(
        ({ createModelProfileRuntime }) => createModelProfileRuntime(pi, ctx, options),
      )
      pi.on("session_start", async (payload, eventCtx) => {
        const context = typeof eventCtx === "object" && eventCtx !== null ? eventCtx : undefined
        const eventCwd: unknown = context === undefined ? undefined : Reflect.get(context, "cwd")
        const cwd = pi.cwd ?? (typeof eventCwd === "string" ? eventCwd : process.cwd())
        rpcSession = {
          cwd,
          isProjectTrusted: () => {
            const check: unknown = context === undefined ? undefined : Reflect.get(context, "isProjectTrusted")
            return typeof check === "function" && Reflect.apply(check, context, []) === true
          },
        }
        await (await load()).start(payload, eventCtx)
      })
      pi.on("session_shutdown", async () => {
        rpcSession = undefined
        await (await runtime)?.shutdown()
      })
      if (pi.sessionKind === "worker") return
      pi.on("input", async (payload, eventCtx) => (await load()).input(payload, eventCtx))
      pi.registerCommand("profile", {
        description: "List, switch, or create a temporary main-session model profile",
        argumentHint: "[name | set <name> <models...> | clear]",
        handler: async (args: string, eventCtx: unknown) => (await load()).command(args, eventCtx),
      })
      pi.registerTool({
        name: "model_profile",
        runs: "brain",
        label: "Create temporary model profile",
        description: "When asked, create or edit a temporary main-session model profile. The user activates it with /profile <name> or by sending the name alone.",
        parameters,
        execute: async (_id: string, args: ProfileToolInput, _signal: unknown, _update: unknown, eventCtx: unknown) =>
          (await load()).create(args, eventCtx),
      })
    },
  }
}
