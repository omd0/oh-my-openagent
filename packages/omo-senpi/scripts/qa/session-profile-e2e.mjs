#!/usr/bin/env bun
import assert from "node:assert/strict"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { createSandbox, credentialDigest, seedSandbox } from "./drive.mjs"
import { launchRpc, sandboxEnv, teardown } from "./kibitzer-sidecar-support.mjs"
import { startMockCompletionsServer } from "./mock-completions-server.mjs"

const evidence = process.argv[2]
assert.ok(evidence, "Pass the evidence directory resolved by senpi-qa")
const sandbox = createSandbox()
seedSandbox(sandbox)
const realDir = join(homedir(), ".senpi/agent")
const digest = credentialDigest(realDir)
const fast = "gpt-6.2-sol-fast"
const requests = []
const server = startMockCompletionsServer({
  steps: [
    { type: "tool_call", name: "model_profile", arguments: { name: "agent-fast", models: [`omo-mock/${fast}`] } },
    { type: "text", text: "Profile created." },
    { type: "text", text: "Normal prompt received." },
  ],
  onRequest: (body) => requests.push(body.model),
})
let session
try {
  const config = join(sandbox.cwd, ".omo", "omo.json")
  const configBytes = JSON.stringify({ model_profile: "omo-mock/mock-1" })
  mkdirSync(join(sandbox.cwd, ".omo"), { recursive: true })
  writeFileSync(config, configBytes)
  writeFileSync(join(sandbox.agentDir, "settings.json"), JSON.stringify({ packages: [], sessionTitle: { enabled: false } }))
  writeFileSync(join(sandbox.agentDir, "models.json"), JSON.stringify({
    providers: { "omo-mock": { api: "openai-completions", apiKey: "mock", baseUrl: await server.ready,
      models: ["mock-1", fast].map((id) => ({
        id, name: id, reasoning: false, input: ["text"], contextWindow: 200000, maxTokens: 8192,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      })),
    } },
  }))
  const extension = process.env.OMO_PROFILE_EXTENSION ?? join(import.meta.dir, "../../plugin/extensions/omo.js")
  session = launchRpc({
    file: process.execPath,
    prefix: [join(import.meta.dir, "../../../../node_modules/@code-yeongyu/senpi/dist/cli.js"),
      "--multi-session", "--session-runtime", "in-process", "--no-extensions", "-e", extension],
  }, sandbox, { ...sandboxEnv(sandbox), CI: "1", OMO_OFFLINE: "1" })
  let seq = 0
  async function request(payload) {
    const id = `profile-${++seq}`
    const response = session.waitFrom(session.mark(), (event) => event.type === "response" && event.id === id, 20000, payload.type)
    session.send({ id, ...payload })
    const result = await response
    assert.equal(result.success, true, JSON.stringify(result.error))
    return result.data
  }
  const { sessionId } = await request({ type: "open_session", cwd: sandbox.cwd, kind: "interactive" })
  await request({ type: "set_client_info", sessionId, capabilities: ["interactive_user"] })
  const configAfterStartup = readFileSync(config, "utf8")
  assert.equal(JSON.parse(configAfterStartup).model_profile, "omo-mock/mock-1")
  const state = () => request({ type: "get_state", sessionId })
  async function prompt(message, settle = false) {
    const mark = session.mark()
    const admission = await request({ type: "prompt", sessionId, message })
    if (settle) await session.waitFrom(mark, (e) => e.type === "agent_settled" && e.sessionId === sessionId, 20000, message)
    return admission
  }
  assert.equal((await state()).model?.id, "mock-1")
  await prompt("Create a temporary profile named agent-fast.", true)
  assert.equal((await state()).model?.id, "mock-1")
  assert.deepEqual(requests, ["mock-1", "mock-1"])
  await prompt("/profile agent-fast")
  assert.equal((await state()).model?.id, fast)
  await prompt("/profile clear")
  assert.equal((await state()).model?.id, "mock-1")
  assert.equal((await prompt("Fast")).disposition, "handled")
  assert.equal((await state()).model?.id, fast)
  assert.equal(requests.length, 2, "profile actions must not prompt the provider")
  await prompt("Please make this fast.", true)
  assert.deepEqual(requests, ["mock-1", "mock-1", fast])
  assert.equal(readFileSync(config, "utf8"), configAfterStartup)
  const realSenpiUntouched = credentialDigest(realDir) === digest
  assert.ok(realSenpiUntouched)
  const report = { pass: true, requestedModels: requests, slashClearRestored: "mock-1", realSenpiUntouched, isolatedAgentDir: sandbox.agentDir }
  writeFileSync(join(evidence, "rpc-result.json"), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
} catch (error) {
  console.error(session?.stderr())
  throw error
} finally {
  if (session) await teardown(session)
  await server.close()
}
