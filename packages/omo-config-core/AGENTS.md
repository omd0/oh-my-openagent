# omo-config-core - Unified Configuration Engine

## OVERVIEW
Harness-neutral schemas, layered JSONC loading, model catalog resolution, atomic edits, and journaled legacy migration.

**Score:** 12; distinct domain: shared configuration authority and its filesystem contracts.
Measured: 124 files, 97% code, own config and src/index.ts boundary, 252 function declarations and 371 export statements; graph centrality unavailable.

## WHERE TO LOOK

| Task | Location | Notes |
|------|----------|-------|
| Public surface | src/index.ts | Schema, loader, models, writer, migration barrels |
| Config shape | src/schema/config.ts | Strict merged schema and permissive layer variant |
| Harness vocabulary | src/schema/harness.ts | native is canonical; senpi is a legacy alias |
| Agent/category settings | src/schema/{agent,category}.ts | Adapter-compatible field names |
| Task/team settings | src/schema/{task,team}.ts | Defaults and partial layer schemas |
| Model/side-panel/memory settings | src/schema/ | Domain schemas and resolvers |
| Layer loading | src/loader/loader.ts | Diagnostics, canonicalization, final defaults |
| Paths and precedence | src/loader/paths.ts | User first, walked project layers farthest first |
| Harness/profile selection | src/loader/resolution.ts | Base, harness, profile, profile harness |
| Unioned denylists | src/loader/disabled-skills.ts | disabled_skills and exclude_models helpers |
| Safe object merge | src/loader/merge.ts | Prototype key stripping at every depth |
| Model aliases and cycles | src/models/ | Site tuning wins over catalog tuning |
| Comment-preserving edits | src/writer/{writer,surgical-edit}.ts | Backup and atomic rename |
| Migration transactions | src/migration/ | Lease, journal recovery, no-clobber merge |

## CONVENTIONS

- Package exports TypeScript source and is sideEffects: false; IO crosses injected filesystem ports.
- User configuration lives only under ~/.omo on every platform; prefer omo.jsonc and fall back to omo.json.
- Project discovery walks toward the environment and OS-account home boundaries without counting a home as another project layer; nearest project wins over ancestors and user.
- Resolve shared base -> harness block -> selected profile -> profile harness; strip control keys and apply defaults once after merging.
- Canonical harness ids are opencode/native/codex. Legacy [senpi] folds first so [native] wins conflicting keys; legacy category names normalize without rewriting free text.
- Profile precedence is explicit option, OMO_PROFILE, OCX_PROFILE, then OPENCODE_CONFIG_DIR ending in profiles/<name>.
- Objects merge recursively; scalars and arrays replace. Dedicated collectors union disabled_skills and exclude_models across loaded scopes.
- Invalid leaves are pruned with invalid-value diagnostics; unknown keys are stripped with dotted-path diagnostics. Unrecoverable layers are skipped; an unrecoverable merged document returns defaults and diagnostics.
- Writers preserve comments, indentation, and trailing commas; existing files receive exclusive-create timestamped backups, then a unique temp file is renamed atomically.
- OmoConfigWriteError carries read/parse/backup/write operation and cause; migration recovers journals before evaluating predicates and records per-target/id markers.

## ANTI-PATTERNS

- Never import OpenCode, Codex, Senpi/Pi, or adapter modules through this harness-neutral package.
- Never restore XDG, APPDATA, or ~/.config/omo user-config lookup; legacy-user-config-purge.test.ts guards it.
- Never load symlinked project .omo/config paths or write through symlinked config targets.
- Never let __proto__, prototype, or constructor survive recursive merge sanitization.
- Never overwrite invalid JSONC, clobber migration targets, or discard user comments and unrelated edits.
- Never hand-edit assets/omo.schema.json; the release process regenerates it.
- Category schema changes must preserve parity with ../omo-opencode/src/config/schema/categories.ts, checked by tests/omo-config-category-drift.test.ts.

## COMMANDS

- tsgo --noEmit -p packages/omo-config-core/tsconfig.json
- bun test packages/omo-config-core
- bun run build:omo-schema

Loader, merge, writer-security, and schema tests are colocated; shared-core-extraction-guard.test.ts enforces the adapter boundary.

### Merge safety (`merge.ts`)

Recursively deep-merges plain objects; scalars and arrays replace. `__proto__`, `prototype`, and `constructor` keys are dropped via `isUnsafeObjectKey` on both the merge key and every nested value (`merge.ts:9`, `merge.ts:22`).

### Writer guarantees (`writer.ts`)

`updateOmoConfig` refuses symlinked target paths and symlinked project `.omo` dirs (`writer.ts:83`, `writer.ts:94`), rejects a target whose existing content is not valid JSONC (`writer.ts:109`), writes a `.bak.<timestamp>` backup of any existing file with exclusive-create collision retries (`writer.ts:36`), applies each `OmoConfigEdit` through jsonc-parser so comments and trailing commas survive, then writes atomically via a unique temp file plus `rename` (`writer.ts:66`). Every failure surfaces as a typed `OmoConfigWriteError` carrying `operation` (`"backup" | "parse" | "read" | "write"`) and the underlying cause (`types.ts:67`).

## DEPENDENCIES & CONSUMERS

- **Depends on:** `@oh-my-opencode/utils` (`parseJsoncSafe`, `isPlainObject`, `isUnsafeObjectKey`), `jsonc-parser`, `zod`.
- **Consumed by:** `packages/senpi-task` (schema types re-used by the task/team config surface), `packages/omo-senpi` (`components/config-resolution` wraps `loadOmoConfig` + `resolveModelReferences`; `components/config-startup` runs the migration engine at startup; `components/task` consumes the resolved config), `packages/omo-opencode` (`plugin-config/omo-config-chain.ts` builds the per-layer OpenCode views and the user-only protected view; `startup-migration.ts` drives the engine; `config-migration/` supplies OpenCode-side discovery + transform), and `packages/omo-codex` (`plugin/shared/src/config-loader.ts` + `config-migration.ts` for the `config.jsonc` group).

## QA

```sh
bun check --no-script --all -p packages/omo-config-core/tsconfig.json
bun test packages/omo-config-core
```

Co-located `*.test.ts` cover the schema (`src/schema/config-schema.test.ts`), the loader precedence and diagnostics (`src/loader/loader.test.ts`), the deep-merge and pollution guard (`src/loader/merge.test.ts`), and the writer plus its symlink/atomicity security path (`src/writer/writer.test.ts`, `src/writer/writer-security.test.ts`). Parent: [`packages/AGENTS.md`](../AGENTS.md).

## GENERATED SCHEMA

The checked-in generated JSON artifact at `assets/omo.schema.json` is written only by the release (#13256): its stamp runs [`script/build-schema.ts`](../../script/build-schema.ts) `assets`, so a PR that changes this package's schema leaves the file alone (`bun run build:omo-schema` writes a local copy to `dist/omo.schema.json`). Its `$id` and editor URL are `https://raw.githubusercontent.com/code-yeongyu/oh-my-openagent/dev/assets/omo.schema.json`, and the file at that URL describes the last release, not the tip of `dev`. This package owns the schema source; the generated JSON artifact remains an ownership-boundary surface outside this package. Category-schema field parity with `packages/omo-opencode/src/config/schema/categories.ts` is pinned by the repo-root guard `tests/omo-config-category-drift.test.ts` (compares the inner `OmoCategoryConfigObjectSchema` shape, since the canonical export wraps a legacy-key preprocessor); schema changes must update both sides or that test fails.
