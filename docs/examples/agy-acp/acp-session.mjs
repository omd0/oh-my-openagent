import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { stripVTControlCharacters } from "node:util";

export function safeText(text) {
  return stripVTControlCharacters(String(text)).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
}

function connect(cwd, onUpdate, onPermission) {
  const child = spawn("agy", ["acp"], { cwd, stdio: ["pipe", "pipe", "ignore"] });
  const pending = new Map();
  let sequence = 0;
  let failure;
  let killTimer;
  const fail = (error) => {
    failure ??= error;
    for (const { reject } of pending.values()) reject(failure);
    pending.clear();
  };
  child.once("error", fail);
  child.stdin.on("error", fail);
  child.once("close", (code, signal) => {
    clearTimeout(killTimer);
    fail(new Error(`agy acp closed (${signal ?? code})`));
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const send = (packet) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...packet })}\n`);
  lines.on("line", async (line) => {
    let event;
    try {
      event = JSON.parse(line);
      if (!event || event.jsonrpc !== "2.0") throw new Error("Invalid ACP message");
    } catch (error) {
      fail(error);
      return;
    }
    if (event.method === "session/update" && event.id === undefined) {
      onUpdate(event.params);
    } else if (event.method && event.id !== undefined) {
      const response = event.method === "session/request_permission"
        ? { result: { outcome: await Promise.resolve().then(() => onPermission(event.params)).catch(() => ({ outcome: "cancelled" })) } }
        : { error: { code: -32601, message: "Unsupported client method" } };
      if (!failure) send({ id: event.id, ...response });
    } else if (pending.has(event.id)) {
      const reply = pending.get(event.id);
      pending.delete(event.id);
      if (event.error) {
        const hint = event.error.code === -32000 ? " If sign-in is required, run `agy acp --login`." : "";
        reply.reject(Object.assign(new Error(`${event.error.message}${hint}`), { code: event.error.code }));
      } else reply.resolve(event.result);
    }
  });
  return {
    request(method, params, timeout = 30_000) {
      if (failure) return Promise.reject(failure);
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`${method} timed out`));
        }, timeout);
        pending.set(id, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        send({ id, method, params });
      });
    },
    cancel(sessionId) {
      if (!failure) send({ method: "session/cancel", params: { sessionId } });
    },
    close() {
      if (killTimer) return;
      child.stdin.end();
      child.kill();
      killTimer = setTimeout(() => child.kill("SIGKILL"), 1500).unref();
    },
  };
}

// Adapted from T3 Code's provider-acp/runtimeModel.ts (MIT; see LICENSE.t3).
function findModelConfigOption(configOptions) {
  return configOptions?.find(
    (option) => option.category === "model" && option.type === "select" && option.id.trim().length > 0,
  );
}

export async function openAgySession({ cwd, onUpdate, onPermission }) {
  let sessionId;
  const acp = connect(cwd, (params) => {
    if (sessionId && params?.sessionId === sessionId) onUpdate(params.update);
  }, (params) => sessionId && params?.sessionId === sessionId
    ? onPermission(params)
    : { outcome: "cancelled" });
  try {
    const init = await acp.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: "pi-agy-acp", title: "Pi / OmO AGY ACP", version: "0.1.0" },
    });
    if (init.protocolVersion !== 1) throw new Error(`Unsupported ACP version: ${init.protocolVersion}`);
    const session = await acp.request("session/new", { cwd, mcpServers: [] });
    sessionId = session.sessionId;
    if (!sessionId) throw new Error("AGY did not return an ACP session ID");
    const config = findModelConfigOption(session.configOptions);
    const choices = config?.options?.flatMap((item) => item.options ?? [item]) ?? [];
    const catalog = new Set(choices.map(({ value }) => value));
    const models = [...new Set([...catalog, ...(session.models?.availableModels ?? []).map(({ modelId }) => modelId)])];
    return {
      models,
      currentModel: session.models?.currentModelId ?? config?.currentValue ?? "default",
      async setModel(modelId) {
        if (!models.includes(modelId)) throw new Error(`Unknown AGY model: ${modelId}`);
        if (catalog.has(modelId)) {
          return acp.request("session/set_config_option", { sessionId, configId: config.id.trim(), value: modelId });
        }
        return acp.request("session/set_model", { sessionId, modelId });
      },
      prompt(prompt) {
        return acp.request("session/prompt", { sessionId, prompt }, 600_000);
      },
      close() {
        acp.cancel(sessionId);
        acp.close();
      },
    };
  } catch (error) {
    acp.close();
    throw error;
  }
}
