# Antigravity ACP for Pi and OmO

This example is opt-in. It uses the OmO-installed Markdown renderer and assumes `agy acp` is available on `PATH` with Antigravity already signed in. From the repository root, launch it explicitly:

```sh
omo -e "$PWD/docs/examples/agy-acp/extension.mjs"
```

For automatic loading, place the example directory in `~/.omo/agent/agy-acp` and create `~/.omo/agent/extensions/agy-acp.js`:

```js
export { default } from "../agy-acp/extension.mjs";
```

Start a fresh `omo` or `pi` terminal. Enter `/model` by itself, then search inside the picker for `gemini-4-hydrogen-medium` and select the `agy-acp` entry. The `agy-acp` provider ID keeps the ACP picker separate from the retired `agy` provider. Use the same picker to switch back to another provider. No separate slash command is needed. The installed picker catalog is a snapshot; the live ACP session validates the chosen model. AGY replies stream as inline Markdown without the `[agy-acp]` message banner, then render in the transcript. AGY conversation state is separate from the host and is discarded on switch-away or restart.

Both local extension entry points use the same implementation and spawn unmodified `agy acp`. Provider registration only supplies picker entries; terminal input is intercepted before the host model loop and sent directly to AGY. Noninteractive inference through the picker entries is unsupported. The extension does not read OAuth files or change the system prompt. The host asks for one-time authorization when AGY requests tool approval. The OmO-managed `agy` subagent is unchanged.

Upstream reference: T3 Code revision `7d8c5d9886bad6f627983be2be7daa30d249552d`, `packages/provider-acp/src/server/runtimeModel.ts` and `AcpSessionRuntime.ts`. The port adapts T3's config-option model discovery and selection to the Pi/OmO extension lifecycle. The original T3 server runtime and its dependencies are not bundled. See `LICENSE.t3`.
