import { openAgySession, safeText } from "./acp-session.mjs";
import { replyMarkdown } from "./reply-view.mjs";

// Keep ACP separate from credentials saved for the retired agy provider.
const provider = "agy-acp";
const modelIds = [
  ...["neon", "carbon", "hydrogen"].flatMap((family) =>
    (family === "carbon" ? ["", "-low", "-medium", "-high"] : ["", "-low", "-medium", "-high", "-xhigh"])
      .map((level) => `gemini-4-${family}${level}`)),
  "gemini-pro-orchestrator-neon", "gemini-pro-orchestrator", "gemini-pro-orchestrator-argon",
  ...["opus", "sonnet"].flatMap((family) =>
    ["", "-low", "-medium", "-high"].map((level) => `claude-${family}-5-5${level}`)),
];

export default function agyExtension(pi) {
  // Catalog registration only: the host inference path must never reach AGY.
  pi.registerProvider(provider, {
    name: "Antigravity (ACP)",
    api: "agy-acp-selection",
    baseUrl: "https://agy-acp.invalid",
    apiKey: "local-acp-selection",
    localOnly: true,
    fallbackEligible: () => false,
    streamSimple() {
      throw new Error("Antigravity ACP accepts terminal prompts only, not host inference requests.");
    },
    models: modelIds.map((id) => ({
      id, name: id, reasoning: false, input: ["text", "image"],
      contextWindow: 1_000_000, maxTokens: 32_768,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    })),
  });
  let session;
  let busy = false;
  let draft;
  const status = (ctx, text) => ctx.ui.setStatus("agy-acp", text);
  pi.registerMessageRenderer("agy-acp", (message, { outputPad }, theme) =>
    replyMarkdown(typeof message.content === "string" ? message.content : "", theme, outputPad));
  const show = (content) => pi.sendMessage({ customType: "agy-acp", content, display: true }, { triggerTurn: false });
  const close = () => {
    session?.close();
    session = undefined;
  };
  pi.on("session_shutdown", close);
  pi.on("session_start", close);
  pi.on("model_select", ({ model }, ctx) => {
    if (model.provider !== provider) {
      close();
      status(ctx, undefined);
    }
  });

  const start = async (ctx, requested) => {
    if (!session) {
      session = await openAgySession({
        cwd: ctx.cwd,
        onUpdate(update) {
          if (draft && update?.sessionUpdate === "agent_message_chunk" && update.content?.type === "text") {
            const text = safeText(update.content.text).slice(0, Math.max(0, 100_000 - draft.text.length));
            if (text) {
              draft.text += text;
              draft.update?.(draft.text);
            }
          }
        },
        async onPermission({ options, toolCall }) {
          const once = options?.find(({ kind }) => kind === "allow_once");
          const reject = options?.find(({ kind }) => kind === "reject_once");
          if (busy && ctx.hasUI && once && await ctx.ui.confirm("AGY tool approval", safeText(toolCall?.title ?? "Allow this action once?"))) {
            return { outcome: "selected", optionId: once.optionId };
          }
          return reject ? { outcome: "selected", optionId: reject.optionId } : { outcome: "cancelled" };
        },
      });
    }
    if (requested !== session.currentModel) {
      await session.setModel(requested);
      session.currentModel = requested;
    }
    status(ctx, `AGY ACP: ${safeText(session.currentModel)}`);
    return session;
  };

  pi.on("input", async (event, ctx) => {
    if (ctx.model?.provider !== provider) return { action: "continue" };
    if (!ctx.hasUI || event.source !== "interactive") {
      throw new Error("Antigravity ACP accepts interactive terminal prompts only.");
    }
    if (busy) {
      ctx.ui.notify("An AGY ACP request is still running.", "warning");
      return { action: "handled" };
    }
    busy = true;
    const reply = { text: "" };
    draft = reply;
    ctx.ui.setWidget("agy-acp-reply", (tui, theme) => {
      const view = replyMarkdown(reply.text, theme);
      reply.update = (text) => {
        view.setText(text);
        tui.requestRender();
      };
      return view;
    });
    let finalText;
    try {
      const active = await start(ctx, ctx.model.id);
      status(ctx, "AGY ACP: working…");
      const prompt = [{ type: "text", text: event.text }];
      for (const image of event.images ?? []) prompt.push({ type: "image", data: image.data, mimeType: image.mimeType });
      const result = await active.prompt(prompt);
      finalText = reply.text;
      if (!finalText) ctx.ui.notify(`Antigravity stopped: ${safeText(result?.stopReason ?? "no text")}`, "warning");
    } catch (error) {
      close();
      finalText = reply.text;
      ctx.ui.notify(`Antigravity: ${safeText(error.message)}`, "error");
    } finally {
      draft = undefined;
      ctx.ui.setWidget("agy-acp-reply", undefined);
      if (finalText) show(finalText);
      busy = false;
      status(ctx, session ? `AGY ACP: ${safeText(session.currentModel)}` : undefined);
    }
    return { action: "handled" };
  });
}
