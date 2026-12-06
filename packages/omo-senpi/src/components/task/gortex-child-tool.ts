import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import type { ToolDefinition } from "@code-yeongyu/senpi"

const directory = join(homedir(), ".local", "share", "pi-gortex-custom")
export const gortexParentExtensionPath = join(directory, "cli-extension.mjs")
export const gortexChildExtensionPath = join(directory, "subagent-extension.mjs")

export async function loadGortexChildTool(logger: { warn(message: string): void }): Promise<ToolDefinition | undefined> {
  if (!existsSync(gortexChildExtensionPath)) return
  try {
    const module: { createGortexTool(options: { readOnly: true }): ToolDefinition } =
      await import(pathToFileURL(join(directory, "gortex-tool.mjs")).href)
    return module.createGortexTool({ readOnly: true })
  } catch (error) {
    logger.warn(`Cannot load standalone Gortex for subagents: ${String(error)}`)
  }
}
