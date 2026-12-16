# omo-native - Native Distribution and Launcher

## OVERVIEW
Distribution adapter publishing npm omo-ai (bins omo and pi), running exact-pinned @code-yeongyu/senpi with the staged omo-senpi extension.

**Score:** 10; distinct launcher/distribution domain: 321 authored/checked-in files, 94% code, own config, measured AST declaration/export thresholds.

## WHERE TO LOOK

| Task | Location | Notes |
|------|----------|-------|
| Dispatch/version/brand | `bin/omo.js`, `bin/lib/launcher.js` | runLauncher; SENPI_BRAND carries name, agent home, OMO_* prefix, wire identity, running-version update channel |
| Resolve/adopt state | `bin/lib/agent-dir.js` | canonicalAgentDir and adoptLegacyFlatState |
| Detect/import setup | `bin/lib/setup-{detect,import,models,report}.js` | Read-only SQLite inputs; plan/classify/consent/write |
| Cache setup suggestions | `bin/lib/setup-detect-{cache,refresh}.js` | Fingerprint every detected input by path/mtime/size plus TTL; detached unref'd refresh child is sole writer |
| Select runtime | `bin/lib/bun-runtime.js` | maybeReexecUnderBun, findBunBinary, probeBunVersion, resolveBunGuard |
| Preserve child lifecycle | `bin/lib/child-process.js` | spawnNode/runChild; POSIX execve handoff, async fallback |
| Prepare Bun entry | `bin/lib/bun-bin-shim.js` | ensureBunBinShim; package-owned shell/JS prelude for POSIX Bun-global installs |
| Diagnose stale engines | `bin/lib/doctor.js` | classifyEngineProcesses and reapStaleEngines |
| Prepare installed engine | `bin/lib/engine-prepare.js`, `bin/senpi-patch.mjs` | Compile-safe css-tree data and RPC stream guard; .omo-engine-prepared version stamp |
| Protect launch-spec modes | `bin/lib/launch-spec-mode.js` | normalizeLaunchSpecMode; launchSpecDoctorLines |
| Guard RPC serialization | `bin/lib/rpc-stream-errors.js` | invalid_stream_event fails prompt and exits 1; also applied after omob engine swaps |
| Explain task coverage | `bin/lib/category-coverage.js`, `category-coverage-entry.ts` | Offline ModelRuntime via plugin/runtime/category-coverage/index.js; read-only auth/models/env, no writes |
| Explain ignored config | `bin/lib/config-doctor.js`, `config-doctor-runtime.ts` | One WARN per ignored key/unloaded file; compiled entry imports runtime directly |
| Update npm/Bun install | `bin/lib/self-update.js`, `bin/lib/update-lock.js` | Windows held-file diagnosis and guarded rollback |
| Find package metadata | `bin/lib/package-paths.js`, `provider-map.json`, `legacy-bun-global-migration.js` | Paths, providers, legacy install migration |
| Reach daemon/thread CLI | `bin/lib/{daemon,thread,host-status}.js` | Contract details below; reference docs under docs/reference/ |
| Prove launcher behavior | `test/AGENTS.md` | Contract suites and real PTY signal proof |

## RUNTIME MODULE DETAILS
- `bin/omo.js` - launcher entry (dispatch, doctor, setup, senpi passthrough)
- brand: the launcher injects a `SENPI_BRAND` profile (name, `~/.omo/agent` home, `OMO_*` env prefix, wire identity, omo-ai update channel of the running version) so the pinned engine presents as omo; `--version` and every self-update spelling are answered by the launcher. See `docs/reference/omo-ai-publishing.md`.
- `bin/lib/` - launcher modules:
  - `launcher.js` — `runLauncher()` dispatch, senpi environment/brand/update routing
  - `agent-dir.js` — `canonicalAgentDir()`, `adoptLegacyFlatState()`, legacy flat-dir migration
  - `setup-detect.js` / `setup-import.js` / `setup-models.js` / `setup-report.js` — harness detection, SQLite read-only import, provider mapping, report rendering
  - `setup-detect-cache.js` / `setup-detect-refresh.js` — the interactive launch's setup-suggestion cache: a
    synchronous, fail-open read of `harness-detect-cache.json` in the canonical agent dir, fingerprinted over
    every detection input (`detectedFilePaths`, mtime+size) with a TTL; a stale or missing cache never blocks
    the engine spawn - it is rebuilt by a detached, unref'd refresh child (`setup-detect-refresh.js`, the only
    writer) while the launch answers from the cached or empty value. `omo setup` and `omo doctor` always run
    full live detection and never read the cache.
  - `bun-runtime.js` / `child-process.js` — `maybeReexecUnderBun`, `findBunBinary`, `probeBunVersion`,
    `spawnNode`/`runChild`. Runtime policy: a machine with bun runs omo on bun, no config needed, and
    every bun is held to `BUN_MIN_VERSION` (1.4.0; node:sqlite + worker_threads). A bun the user chose
    (a bun-global install or `OMO_RUNTIME=bun`) that is older fails at startup with `OmO needs Bun >= 1.4.0
    (found X); run \`bun upgrade\`` instead of silently switching runtimes; any other install (npm,
    project-local, bunx) probes the discovered bun and stays on node when it is older. A process already
    running on an older bun nobody chose (`resolveBunGuard`) hands off to a real node pinned with
    `OMO_RUNTIME=node`, or fails with the same message when there is none (#9563). `OMO_RUNTIME=node`
    always stays on node.
    POSIX handoffs use `execve` with argv[0], preserving the PID, args and environment without a
    resident wrapper. Windows, missing execve and thrown execve retain async `runChild`. The fallback forwards `SIGTERM`/`SIGHUP`, waits up to
    `OMO_SIGNAL_GRACE_MS` (default 10s), then re-raises an ignored signal. It waits for `SIGINT`
    without forwarding it twice. Never use `spawnSync` for these long-lived handoffs.
  - `bun-bin-shim.js` — `ensureBunBinShim`: prepares a shell/JS prelude in the package-owned
    entrypoint so `omo` starts without node on PATH (every installed POSIX copy): `bin/omo.js` ships
    `#!/usr/bin/env node` plus a sh launcher line 2 (bun, then node, else one line and exit 127), and
    preparation swaps ONLY line 1 for `#!/bin/sh`: idempotent, same-directory temp + rename keeping the
    mode, only this user's regular file at `<pkg>/bin/omo.js` (realpath, no symlink out), one stderr
    line on failure, never blocking (`bun-bin-shim-entry-rewrite.test.ts`). Keep line 2 unformatted
    (`.prettierignore`). Launch
    and trusted postinstall prepare it (#9293, #15865); bun and npm block that postinstall by
    default, so `omo update` runs `bun add -g --trust`. Both global bin paths
    remain Bun-owned symlinks; only marked legacy wrappers for this install are restored to links
    (#11019). Windows keeps the shipped Node shebang: its npm and bun shims are generated from it,
    so the shipped file and the package.json bin stay `#!/usr/bin/env node`. A first manual upgrade from an older
    shim can fail before the new code runs; one new-version launch migrates it for the next update.
  - `diagnostics.js` — the SDK `diagnostics` namespace's one body (`run`, `models`,
    `fixReflectionLock`, `reapStaleEngines`), `// @ts-check` against `diagnostics-contract.d.ts`;
    each call takes its ports as one argument with real defaults and answers findings as data
    (`diagnostics-findings.js` holds the shape and the `<PREFIX> <message>` rendering). `run`
    composes the npm launcher's and the compiled binary's section lists (`diagnostics-run.js`).
  - `doctor.js` — `omo doctor` as the adapter over that core for both binaries: parse argv, one
    call, render. `engine-processes.js` splits live engines into stale (interactive, PPID 1),
    attached and managed (`--mode`); `reapStaleEngines` terminates ONLY explicitly named pids that
    are still stale at request time. Pattern-killing is forbidden.
  - `engine-prepare.js` - the installed-engine preparation (compile-safe css-tree data; the Claude Code UA floor rewrite went away with senpi#5131, and the RPC stream guard is senpi's own `createRpcStdoutSink` since senpi#7658). postinstall (`bin/senpi-patch.mjs`) runs it and stamps the engine tree with `.omo-engine-prepared` (the omo-ai package version); the launcher runs `ensureEnginePrepared` before every engine start so an install whose scripts never ran (`ignore-scripts=true`, Bun's blocked postinstalls) is prepared on first launch (#8713). A failure warns with the reinstall command and never blocks the launch.
  - `launch-spec-mode.js` - `normalizeLaunchSpecMode` strips group/world write bits from `plugin/daemon-launch-spec.json` (regular file owned by this user only, `lstat`, never through a symlink; no-op on win32) because npm/bun extraction applies the installer's umask and the task host refuses a writable spec (#9208). `engine-prepare.js` `preparePluginLaunchSpec` runs it fail-open on every launch (`preparedSenpi()`, before `omo doctor`) and in postinstall; `launchSpecFindings` gives `omo doctor` (npm and compiled) a fail finding with the fix when the host would still refuse the spec.
  - `category-coverage.js` - the task-category coverage lines of doctor and the setup summary: the pinned engine's
    offline ModelRuntime (read-only auth.json, models.json, env keys; nothing written) classified by the senpi-task
    resolver through `plugin/runtime/category-coverage/index.js`, which `build:omo-native` bundles from
    `category-coverage-entry.ts`. Fail-open: any error prints no line and omits the row.
  - `config-doctor.js` - doctor's `WARN config: <file>: <key> ignored (...)` lines, one per key the omo.json loader dropped, one per file it did not load, and one per unresolvable `agents.<name>.prompt_append` value (`<file>: agents.<name>.prompt_append could not be resolved (<reason>): <value>`), from `configDoctorFindings` (`config-doctor-runtime.ts`, each finding keeping its loader diagnostic as details) through the same staged runtime bundle; the compiled entry imports it directly. A runtime that cannot load prints `WARN config: diagnostics unavailable: <reason>`.
  - `self-update.js` / `update-lock.js` - `omo update` for npm/bun installs. On Windows a manager failure that reports a held file (EPERM/EBUSY, `NtSetInformationFile`) is retried with backoff; if it stays held, the report names the file, the processes holding it (CIM list filtered to `omo-ai`, `@code-yeongyu/*` and the held package in the global `node_modules`; EACCES is a permission failure, never retried) and one action, a bare EPERM counts only for a rename/unlink/rmdir, and only a failed run whose install can no longer be read reinstalls the previous version once; any readable version is kept (#10090).
  - `package-paths.js`, `provider-map.json`, `legacy-bun-global-migration.js`
- **agent state lives in ONE canonical directory: `~/.omo/agent`.** `bin/lib/agent-dir.js` owns that answer (`canonicalAgentDir`), and the launcher, `omo doctor`, `omo setup` and the locally installed launcher (`packages/omo-senpi/src/install/local-launcher.ts`) all resolve it from there - never by composing their own default. An explicit `OMO_CODING_AGENT_DIR` (or legacy `SENPI_CODING_AGENT_DIR` / `PI_CODING_AGENT_DIR`) still wins, and `adoptLegacyFlatState` carries state left in the pre-unification flat `~/.omo` layout forward once, so unifying the location never reads as another reset.
- `install-receipt.ts` / `launcher-provision.ts` - the standalone install receipt (`docs/reference/omo-install-contract.md`). The installer scripts in `packages/get-worker/scripts/` write `.omo-install.json` beside the launcher and `~/.omo/install.json`; `provisionLauncher` runs on every compiled launcher start, before the `--version` fast path, and `reconcileInstallReceipts` rewrites a receipt that names this launcher and no longer states its version. That one start is how the installers' and `omo update`'s closing `<launcher> --version` leave the receipt true, an update run by an older release included. It never creates a receipt, never touches one that names another launcher, and never throws into the start.
- `bin/omo-agent-toolkit.js` - internal delegate to the staged toolkit runtime, NOT an npm bin
- `test/` - package-contract and launcher tests; `pty-signal-qa.py` is the real-surface QA harness
  (boots the real chain on a pty whose session leader outlives the launcher, SIGTERMs the launcher,
  asserts the engine ran its own graceful shutdown and left no survivor)

## CONVENTIONS

- ESM uses explicit .js imports and node: builtins; runtime requires Node >=24, tests use Bun. Paths derive from import.meta.url and agent-dir helpers.
- Publish prereleases on beta and stable versions on latest. Launcher answers --version and every self-update spelling; docs/reference/omo-ai-publishing.md owns release mechanics.
- Build stages plugin/ with --extension <pkgRoot>/plugin; generated payload is gitignored and never committed.
- All launchers, doctor, setup, and the local-install launcher resolve state through canonicalAgentDir: ~/.omo/agent. OMO_CODING_AGENT_DIR, then legacy SENPI_CODING_AGENT_DIR/PI_CODING_AGENT_DIR override; adoptLegacyFlatState carries pre-unification flat ~/.omo state forward once without overwriting canonical files.
- Interactive suggestions use a synchronous fail-open harness-detect-cache.json read; stale/missing cache never blocks spawn. Only the refresh child writes it. Explicit setup/doctor always perform live detection.
- Discovered Bun runs omo when >=BUN_MIN_VERSION 1.4.0 (node:sqlite and worker_threads). User-chosen old Bun (Bun-global/OMO_RUNTIME=bun) fails with the upgrade message; old discovered Bun on npm/project-local/bunx stays on Node. Unchosen already-running old Bun hands off to real Node with OMO_RUNTIME=node or fails; explicit OMO_RUNTIME=node always stays Node.
- POSIX execve preserves PID, argv[0], args, environment. Windows/missing/thrown execve uses async runChild: forward SIGTERM/SIGHUP, allow OMO_SIGNAL_GRACE_MS (10s default), then re-raise ignored signal; await SIGINT without double-forwarding.
- Bun shim preparation is fail-open on trusted postinstall and launch. Both global bin paths stay Bun-owned symlinks; restore only marked legacy wrappers for this install. Windows/npm retain Node shebang; first manual upgrade from old shim can fail before migration, then one new-version launch prepares the next update.
- Engine preparation runs in postinstall and before every engine start, including ignored/blocked install scripts. Launch-time failure warns with reinstall command without blocking launch; the old Claude Code UA-floor rewrite is gone (senpi#5131).
- Launch-spec preparation strips group/world write bits only from this user's regular, lstat-checked plugin/daemon-launch-spec.json, never symlinks; no-op on Windows. Run fail-open before doctor and on each preparedSenpi launch/postinstall; npm and compiled doctor report FAIL plus fix when still unsafe.
- RPC preparation is idempotent; missing target/bindings (including shutdown) or unsupported serializer shape fails installation. Recheck required bindings even when already prepared.
- Coverage diagnostics fail open with no line/row on error. Config diagnostics warn once per dropped key or unread file; unloadable runtime prints WARN config: diagnostics unavailable: <reason>.
- Windows update retries only held-file EPERM/EBUSY/NtSetInformationFile with backoff; bare EPERM qualifies only for rename/unlink/rmdir. EACCES is never retried. Persistent holds name file, one action, and CIM holders filtered to omo-ai/@code-yeongyu/*/held global package. Reinstall the previous version once only after failure leaves the install unreadable; preserve every readable version.

## DAEMON AND THREAD CONTRACTS

- Daemon syntax: run|adopt|status|stop [--drain] [--all [--wait [--timeout <s>]]]|handoff|gc [--prune-store-index]|rollback-prepare. run maps to engine host ensure on rpc.sock; no attach command, and a terminal never joins a host. Status/gc/handoff/stop --all/rollback cover operator rpc.sock, p-* task, and i-* desktop endpoints through daemon-{operations,status,rollback}.js.
- Daemon --foreground exits 2 before invoking engine, after unknown-command and win32 refusal (exit 4); --persistent is accepted/ignored. daemon-args.js owns flags and exit codes 2/3/4/5; daemon-doctor-report.js owns doctor lines. Compiled entry re-runs ITSELF with host args because process.execPath is omo. See docs/reference/omo-daemon.md.
- TUI endpoint rows render tui <name> pid <n> cwd <path>, count in aggregate.terminals, never live hosts. operable() excludes them from lifecycle operations and handoff reports skips. gc remains plain host gc, whose evidence reaps dead terminals; no --kinds engine CLI option exists.
- adopt <session> [--interrupt] [--force] [--json] locates live rpc_host sessions via thread SDK, calls release_session, then launches --session <path> in that session's cwd with nonblank dropped user messages after --. Refusal (turn_active/attached/session_busy/already-terminal) exits 4; not-found/not-served/unknown_session exits 3; release_failed twice exits 5; release_failed followed by unknown_session counts released.
- All adopted text after -- is message text. compile-args.ts launchOptions, buildSenpiArgs, banner gate, and isInternalSupervisorLaunch inspect options only before -- so replayed --no-extensions cannot strip the plugin.
- Thread syntax: list|send|read|bind|unbind|rebind|bindings|report|answer|outbox|ack [--json]. thread-args.js/THREAD_EXIT own parsing and codes; thread-output.js owns human output. SDK at plugin/runtime/thread-sdk/sdk.js runs as cli:<uid>, never starts a host, and enumerates endpoints through daemon status's engine inventory.
- loadThreadSdk supplies createCliRemoteSurface; alias sign-in loads extensions/omo-device-account.js on first use. Reads resolve aliases/other-device threads through the sidecar when available, keeping local-only behavior otherwise. Probe node:sqlite lazily before loading SDK; unavailable exits 4 (sqlite-import-discipline.test.ts).
- Absent thread flags become undefined SDK fields. Invalid --mode/--direction or empty send are usage errors. --json prints one error JSON value even for CLI-side usage/win32/no-sqlite failures. answer requires explicit --binding. send --binding is connector inbound: --mode auto|follow_up is binding-capped; --author-id/--author-name/--author-user-id require binding on send and answer.
- Thread exits: 0 ok, 1 data refusal, 2 usage, 3 host_unavailable, 4 win32/no node:sqlite, 5 internal_error. JSON shapes are contracts in docs/reference/omo-thread.md.
- host status --all enriches each tui row with readSessionFacts(owner.session.path).updated_at as last_activity_at, else null. Compiled self re-run sets OMO_HOST_STATUS_RAW=1 to prevent duplicate enrichment.

## ANTI-PATTERNS

- Never recompose agent-home defaults outside agent-dir.js, use spawnSync for long-lived handoffs, or pattern-kill engines.
- Doctor may terminate only explicitly named PIDs still classified stale at request time (interactive PPID 1); attached/managed --mode engines are distinct.
- Never write source SQLite stores during setup or treat missing setup cache as a startup failure.
- Never run daemon lifecycle commands on terminal endpoints, infer an answer binding, or parse adopted user messages as CLI options.

## COMMANDS

- Repository root: bun run build:omo-native; bun test packages/omo-native/test; bunx tsc -p packages/omo-native/tsconfig.json --noEmit.
- Entry smoke: node packages/omo-native/bin/omo.js --version.
- Signal QA: python3 packages/omo-native/test/pty-signal-qa.py packages/omo-native/bin/omo.js /tmp/qa.txt; installed Bun exercises that chain, OMO_RUNTIME=node exercises Node.

Release mechanics and the beta-channel contract: `docs/reference/omo-ai-publishing.md`.

## omo daemon

`bin/lib/daemon.js`: `omo daemon run|adopt|status|stop [--drain] [--all [--wait [--timeout <s>]]]|handoff|gc [--prune-store-index]|rollback-prepare`, a thin wrapper over the engine's `senpi host`. `run` maps to the engine's `ensure` of the operator daemon on `rpc.sock` (there is no `attach`: a terminal never joins a host, and `adopt` moves a host session into a terminal instead), then sends that daemon senpi's `warm` through the thread SDK (`warmDaemon`) so it loads omo with no session open and declares the #13037 delivery consumer; a refused or failed warm prints one stderr line and the run still exits 0; `status`, `gc`, `handoff`, `stop --all` and `rollback-prepare` cover every endpoint (the operator daemon, each session's `p-*` task host, each Desktop `i-*` thread host) through `daemon-operations.js`, `daemon-status.js` and `daemon-rollback.js`. `--foreground` on any subcommand exits 2 before the engine is called (after the unknown-subcommand check and the win32 refusal, which exits 4), because the engine host always detaches; `--persistent` is accepted and ignored. Exit codes 2/3/4/5 live in `daemon-args.js` with the flag sets and argv helpers; the `omo doctor` lines come from `daemon-doctor-report.js`. The compiled entry re-runs ITSELF with `host ...` to reach the engine (process.execPath is omo there). Reference: `docs/reference/omo-daemon.md`.

Terminal (`endpoint_kind: "tui"`) rows: `daemon-status.js` renders them `tui <name> pid <n> cwd <path>` and counts them in `aggregate.terminals`, never as live hosts; `daemon-operations.js` `operable()` keeps every lifecycle command (handoff, `stop --all`, its wait) off them, and handoff prints them skipped. `gc` stays the plain `host gc`, which already reaps a dead terminal by evidence (senpi has no `--kinds` CLI option). `omo daemon adopt <session> [--interrupt] [--force] [--json]` (`daemon-adopt.js`): locate through the thread SDK (alive on an `rpc_host` endpoint), senpi `release_session`, refusal -> exit 4 (`turn_active`, `attached`, `session_busy`, ..., "already a terminal session"), 3 (not found, not served, `unknown_session`), 5 (`release_failed` twice); `release_failed` then `unknown_session` counts as released. The launcher then runs the interactive launch on `--session <path> [-- <dropped user messages>]` in the session's cwd (the `{ launch, cwd }` outcome); blank messages are dropped. Everything after `--` is message text: the compiled entry's argv scans (`compile-args.ts` `launchOptions`, used by `buildSenpiArgs`, the banner gate and `isInternalSupervisorLaunch`) read only the options before it, so a replayed `--no-extensions` cannot start the adopted session without the plugin.

## omo thread

`bin/lib/thread.js` (+ `thread-args.js` parser and `THREAD_EXIT`, `thread-output.js` human lines): `omo thread list|send|read [--json]`, a thin wrapper over the plugin's thread SDK (`plugin/runtime/thread-sdk/sdk.js`, omo-senpi `components/thread/sdk.ts`) run as `cli:<uid>`; an unexpected exception answers fixed text and its details go only to the owner-only log `thread-unexpected-log.js` writes under the agent dir, which the message names (B8, #14951); `loadThreadSdk` also hands the SDK the thread client sidecar's `createCliRemoteSurface` (its alias sign-in from `extensions/omo-device-account.js`, loaded on first alias use), so `omo thread read` resolves an alias or another device's thread as `thread_read` does, and keeps the local-only read when the sidecar does not offer it; it never starts a host, and endpoints are enumerated through the same engine call `omo daemon status` makes. `node:sqlite` is probed with a lazy import before the SDK loads (a runtime without it exits 4; `sqlite-import-discipline.test.ts` covers the file). An absent flag reaches the SDK as an `undefined` field, which every SDK method reads as absent. A `--mode` value outside its set and an empty `send` text are usage errors, and with `--json` every CLI-side failure (usage, win32, no `node:sqlite`) still prints one error JSON value. Exit codes: 0 ok, 1 refused as data, 2 usage, 3 `device_unavailable`, `device_service_unavailable` or `signed_out`, 4 win32 or no `node:sqlite`, 5 `internal_error`. The `--json` shapes are a contract: `docs/reference/omo-thread.md`.

`bin/lib/host-status.js`: `omo host status --all` (launcher and compiled entry) is the engine's inventory with `last_activity_at` added to each `tui` row (the plugin thread SDK's `readSessionFacts(owner.session.path).updated_at`, else `null`); the compiled entry marks its self re-run with `OMO_HOST_STATUS_RAW=1` so the engine call is not enriched again. Reference: `docs/reference/omo-daemon.md`.
