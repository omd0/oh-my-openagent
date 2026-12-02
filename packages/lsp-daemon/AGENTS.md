# lsp-daemon -- Shared Per-User LSP Daemon

## OVERVIEW
Authenticated per-user LSP daemon with a stdio MCP proxy and tool client, shared across harness sessions.

Score: 10; distinct domain: daemon/proxy transport, runtime identity, and packaged client.
Vendored `@code-yeongyu/lsp-daemon`; Node >=20, npm, vitest, biome.
The LSP manager/MCP handlers come from `lsp-core`; framing helpers come from `mcp-stdio-core`.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| CLI dispatch | `src/cli.ts`, `src/run-daemon.ts` | `mcp` default or `daemon` |
| Stdio lifetime | `src/proxy.ts` | Watchdog and stdin-close cancellation |
| Listener lifecycle | `src/daemon-server.ts` | Manager, pid/endpoint files, idle shutdown, signals |
| Request transport | `src/daemon-client.ts` | Auth, startup retries, cancellation, diagnostics/format |
| Startup | `src/ensure-daemon.ts` | Probe, detached spawn, bounded readiness, failure cooldown |
| Request isolation | `src/request-routing.ts` | Authentication and `_context` extraction |
| Runtime identity | `src/runtime-contract.ts`, `src/paths.ts` | Override validation and versioned paths |
| Ownership | `src/ownership.ts`, `src/ipc-protocol.ts` | Owner ping, token envelope, protocol version |
| Public package surface | `src/client.ts`, `package.json` | `./client`, `./cli`, bin `omo-lsp-daemon` |
| QA | `scripts/qa/`, `test/` | Socket smoke, commit barrier, client and portability contracts |

## SUBSYSTEMS
| File | Role |
|------|------|
| `cli.ts` | Bin `omo-lsp-daemon`. `mcp` (default) → `runMcpStdioProxy()`; `daemon` → `runDaemon()` |
| `proxy.ts` | `runMcpStdioProxy()`: reads JSON-RPC lines from stdin; `tools/call` → daemon via client; other LSP MCP requests handled locally; startup watchdog + aborts on stdin close |
| `daemon-server.ts` | `startDaemonServer()`: `net.createServer` on the socket, owns the LSP manager, idle auto-shutdown, pid/endpoint files, SIGTERM/SIGINT cleanup |
| `daemon-client.ts` | `callToolViaDaemon()` / `callDiagnosticsViaDaemon()`: connect to socket, send tool call, await response; honors `AbortSignal`, sends `$/cancelRequest` on abort/timeout |
| `daemon-lease.ts` | `holdDaemonLease()`: one unref'd `omo/attach` connection per process using the daemon, held for that process's lifetime |
| `ensure-daemon.ts` | `ensureDaemonRunning()`: probe → lock → spawn detached daemon → poll until reachable (DI'd deps for tests); accepts `AbortSignal`, which cancels pending startup |
| `request-routing.ts` | `handleDaemonMessage()`: strips `_context` (cwd/env) from args, runs request inside that `RequestContext` |
| `runtime-contract.ts` | Exact three-variable runtime override contract + typed validation errors |
| `paths.ts` | OMO-owned versioned socket/lock/pid/log path resolution |
| `lock.ts` | Single-flight file lock + `unlinkQuietly` |
| `socket-jsonrpc.ts` | Newline-delimited JSON-RPC framing over the socket |
| `run-daemon.ts` | `daemon` subcommand entry (boots the server) |
| `index.ts` | Barrel: `runMcpStdioProxy`, `ensureDaemonRunning`, `callToolViaDaemon`, `callDiagnosticsViaDaemon`, `daemonPaths`, `disposeDefaultLspManager` |

## CONVENTIONS
- Proxy forwards `tools/call` to the daemon; other MCP requests remain local.
- Each call carries validated `_context`; `runWithRequestContext` isolates its cwd,
  config paths, install decisions, and capabilities before the LSP core handler.
- Startup watchdog defaults to 10 seconds; first handler invocation clears it.
  Expiry destroys stdin, logs `[lsp-daemon]` to stderr, and handles premature-close errors.
- Stdin end/close aborts the proxy controller; cancellation reaches startup and
  sends authenticated `$/cancelRequest` with the original request id.
- Startup transport retries are bounded; authentication refresh is allowed once.
  Cancelled calls, already-written request errors, and non-retryable rename errors stop retrying.
- Idle exit requires 30 minutes, no live connections, and zero managed LSP clients.
- Default state is `~/.omo/lsp-daemon/v<version>`; `OMO_LSP_DAEMON_DIR` must be absolute.
- `OMO_LSP_DAEMON_CLI`/`OMO_LSP_DAEMON_VERSION` are a pair; reject singletons
  before path creation/spawn. CLI must be an existing absolute regular file;
  version must match `[A-Za-z0-9][A-Za-z0-9._+-]{0,127}`.
- Unix sockets use `daemon.sock`, with hashed tmp fallback at 100 path characters;
  Windows pipes hash canonical version directory plus user discriminator. Authentication stays mandatory.
- Daemon children detach with ignored stdin, log-redirected output, and `unref()`.
  Windows background spawns use `windowsHide: true`; spawn errors go to the log.
- Executable selection preserves existing `process.execPath`, then existing absolute
  `process.argv0`, then PATH `node`.
- Build stages fresh TypeScript declarations and Bun Node-target ESM bundles,
  stamps runtime versions, then replaces dist with rollback protection.
- OpenCode bootstrap resolves the package `./cli` export. Source mode runs `src/cli.ts`
  with Bun and pairs that CLI override with the package version.
- Adapter request translators use the three `LSP_TOOLS_MCP_*` inputs for project
  config paths (`.opencode/lsp.json`, `.omo/lsp.json`, `.omo/lsp-client.json`),
  OpenCode user configuration, and install-decision paths.

## ANTI-PATTERNS
- Never derive frozen `test/fixtures/legacy-path-vectors.json` from the new resolver;
  those pre-migration Unix, hashed Unix, and Windows vectors are cleanup input.
- Never replay a mutation after an uncertain already-written request.
- Never let old deleted dist artifacts survive a successful replacement build.
- Do not confuse the Node runtime target with the Bun bundler used during build.

## FLOW
```
session → omo-lsp-daemon (mcp proxy, stdio)
   ├─ ensureDaemonRunning(): probe socket
   │     ├─ reachable → reuse
   │     └─ down → tryAcquireLock → spawn detached `cli.js daemon` → poll until reachable
   ├─ tools/call (+ _context {cwd,env}) → daemon-client → unix socket
   │     └─ daemon: handleDaemonMessage → runWithRequestContext(cwd/env) → lsp-tools-mcp handler
   └─ non tool-call LSP MCP request → handled locally in the proxy
```

## NOTES

- **Startup watchdog:** the proxy exits if no MCP request arrives within `startupTimeoutMs` (default `DEFAULT_STARTUP_TIMEOUT_MS` = 10 s). The first handler invocation clears the watchdog; on expiry it destroys stdin and writes a `[lsp-daemon]` diagnostic to stderr, then swallows the resulting `ERR_STREAM_PREMATURE_CLOSE`.
- **Cancellation lifecycle:** the proxy owns an `AbortController` aborted on stdin `end`/`close`. That signal threads through `callToolViaDaemon` into `ensureDaemonAvailable` (rejects `DaemonRequestCancelledError`) and `sendToolCall`, which sends a `$/cancelRequest` (auth envelope + request id) to the daemon and rejects. `callToolViaDaemon` retries only on auth refresh; it breaks on `DaemonRequestCancelledError` and on a `DaemonRequestError` that was already written or names a non-retryable tool (`rename`/`lsp_rename`).
- **QA smoke scripts:** `scripts/qa/cancellation-smoke.mjs` drives one deterministic socket-to-LSP cancellation end-to-end; `scripts/qa/commit-barrier-smoke.mjs` proves an aborted `textDocument/rename` emits `$/cancelRequest` before any workspace edit applies (an abort mid-apply still commits exactly one edit, reported as a late abort). Both take the repo root as `argv[2]` and are wired into the codex-qa/opencode-qa `lsp-e2e.sh` drivers.
- **Per-request context threading:** the proxy injects `_context` (cwd + env allowlist) into each `tools/call`; the daemon runs that request inside `runWithRequestContext` so one shared process correctly serves many working directories.
- **No start for unclaimed files:** `callToolViaDaemon("diagnostics")` for a file whose extension no configured or builtin server claims returns lsp-core's `unclaimedFileDiagnostics` answer (the `not_configured` result the daemon itself would give) without ensuring the daemon, so a session that only writes such files (senpi replays an eval cell's written files as `write` results) never leaves a daemon behind.
- **Lifetime (#15470):** `callToolViaDaemon`'s default ensure takes this process's lease after the daemon is reachable: one connection per process and daemon that sends `omo/attach` and is then unref'd, so it never keeps the process alive. The daemon ends (language servers disposed, metadata removed) the moment the last leased connection closes, which the OS does on any process exit, SIGKILL included. Concurrent engines share it; a lease refused because the daemon is ending makes the client start a fresh one once. Callers that inject their own `ensure` take no lease.
- **Idle shutdown:** a daemon that never saw a lease self-exits after 30 min (`DEFAULT_IDLE_SHUTDOWN_MS`) once there are no live connections AND `getLspManager().clientCount() === 0`.
- **State root:** `$OMO_LSP_DAEMON_DIR` when it is already absolute, otherwise `~/.omo/lsp-daemon`; every runtime is isolated under `v<version>`.
- **Runtime overrides are paired:** `$OMO_LSP_DAEMON_CLI` and `$OMO_LSP_DAEMON_VERSION` must be both absent or both present. A singleton pair fails before path creation or spawn. Explicit CLI paths must be absolute existing regular files; versions must match `[A-Za-z0-9][A-Za-z0-9._+-]{0,127}`.
- **Socket path:** Unix uses `<version-dir>/daemon.sock` and keeps the short hashed `tmpdir()` fallback when the natural path reaches 100 characters. Windows binds the pipe digest to the canonical version directory plus the current user discriminator; request authentication remains the security boundary.
- **OpenCode bootstrap:** dist/bootstrap resolves the package `./cli` export instead of deep-running generated files. Source mode runs the actual `src/cli.ts` with Bun and sets the paired `OMO_LSP_DAEMON_CLI`/`OMO_LSP_DAEMON_VERSION` override to that source CLI plus the package version. The OpenCode adapter supplies only the three `LSP_TOOLS_MCP_*` translator inputs for request context: `.opencode/lsp.json`, `.omo/lsp.json`, `.omo/lsp-client.json`, then the OpenCode user config and install-decision paths.
- **Legacy cleanup input:** `test/fixtures/legacy-path-vectors.json` freezes the pre-migration natural Unix, hashed Unix, and Windows named-pipe paths for the installer cleanup work. Do not regenerate those paths from the new resolver.
- **Clean builds:** `scripts/clean-dist.mjs` removes the complete old `dist` tree before TypeScript and Bun emit new artifacts, so deleted generated files cannot survive a build.
- **Spawn is detached + log-redirected:** child runs `node cli.js daemon` with `stdio: ["ignore", logFd, logFd]` (→ `daemon.log`) and `unref()`, so the parent session never blocks on it. On Windows every detached/background spawn sets `windowsHide: true` (daemon spawn, version reaper) so periodic helpers never flash a conhost window. The launcher preserves `process.execPath` while it exists, falls back to an existing absolute `process.argv0`, then to PATH-resolved `node`; spawn errors are recorded in the log instead of escaping as an uncaught child-process event.
- **Build before use:** `bun run build:lsp-daemon` (`npm ci` + `npm run build`) before anything needing `dist/`. Shipped via the root `package.json` `files` array (`packages/lsp-daemon/{package.json,dist}`).

## COMMANDS
From root: `bun run build:lsp-daemon` (`npm ci` + `npm run build`) before using dist.
Package-local: `npm test`, `npm run typecheck`, `npm run lint`, `npm run check`,
and `npm run smoke:client-package`; root publication carries package.json and dist.
`node packages/lsp-daemon/scripts/qa/cancellation-smoke.mjs <repo-root>` proves cancellation;
`commit-barrier-smoke.mjs` proves rename cancellation precedes edits, while mid-apply
abort commits one edit and reports late abort. Both feed codex-qa/opencode-qa LSP drivers.
