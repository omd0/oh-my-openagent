import { mkdtemp, readdir, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, dirname, join, relative } from "node:path"

import { buildExtension, extensionBuildPaths, resolveOutputs, sdkRuntimeStampPath } from "./build-extension-core.mjs"
import { checkTrackedOutputs } from "./check-tracked-outputs.mjs"
import { SDK_RUNTIME_CHUNK_FILE, sdkRuntimeChunkPaths } from "./runtime-files.mjs"

/**
 * Compares current outputs with an independent build. The output table is shared with
 * the build, so fork sidecars and upstream artifacts are both checked.
 */
export async function checkExtensionCurrent(options = {}) {
  const current = resolveOutputs(options)
  for (const path of outputPathsOf(current).values())
    if ((await readOutput(path)) === undefined) return { ok: false, reason: "missing-output", output: path }
  const ownsReproduction = options.expectedRoot === undefined
  const tempRoot = ownsReproduction ? await mkdtemp(join(tmpdir(), "omo-senpi-build-check-")) : options.expectedRoot
  try {
    const reproduction = resolveOutputs({ outputPath: join(tempRoot, "omo.js") })
    if (ownsReproduction) await buildExtension({ outputPath: reproduction.output })
    const pairs = await outputPairs(current, reproduction, tempRoot)
    const content = await outputsCurrent(pairs)
    if (!content.ok) return content
    const stray = await strayChunk(current, reproduction)
    if (stray !== undefined) return { ok: false, reason: "stale-output", output: stray }
    if (isCanonical(current)) {
      const untracked = checkTrackedOutputs(
        extensionBuildPaths.repoRoot,
        pairs.map(([path]) => path),
      )
      if (untracked !== undefined) return untracked
    }
    return { ok: true, ...current }
  } finally {
    if (ownsReproduction) await rm(tempRoot, { recursive: true, force: true })
  }
}

async function outputPairs(current, reproduction, reproductionRoot) {
  const named = new Map()
  const currentPaths = outputPathsOf(current)
  for (const [key, path] of outputPathsOf(reproduction)) named.set(path, currentPaths.get(key))
  const currentChunkDir = dirname(currentPaths.get("sdkRuntimeStamp"))
  for (const name of await sdkRuntimeChunkNames(reproduction))
    named.set(join(chunkDir(reproduction), name), join(currentChunkDir, name))
  const pairs = []
  for (const expected of await filesUnder(reproductionRoot))
    pairs.push([named.get(expected) ?? join(dirname(current.output), relative(reproductionRoot, expected)), expected])
  return pairs
}

function chunkDir(outputs) {
  return dirname(sdkRuntimeStampPath(outputs.sdkRuntimeOutputs))
}

async function sdkRuntimeChunkNames(outputs) {
  const stamp = await readFile(sdkRuntimeStampPath(outputs.sdkRuntimeOutputs), "utf8")
  return sdkRuntimeChunkPaths(stamp).map((path) => basename(path))
}

async function strayChunk(current, reproduction) {
  const listed = new Set(await sdkRuntimeChunkNames(reproduction))
  const name = (await readdir(chunkDir(current))).find((file) => SDK_RUNTIME_CHUNK_FILE.test(file) && !listed.has(file))
  return name === undefined ? undefined : join(chunkDir(current), name)
}

function outputPathsOf(outputs) {
  const paths = new Map()
  for (const [key, value] of Object.entries(outputs)) {
    if (typeof value === "string") paths.set(key, value)
    else for (const [row, path] of Object.entries(value)) paths.set(`${key}.${row}`, path)
  }
  paths.set("sdkRuntimeStamp", sdkRuntimeStampPath(outputs.sdkRuntimeOutputs))
  return paths
}

function isCanonical(outputs) {
  const canonical = outputPathsOf(resolveOutputs({}))
  return [...outputPathsOf(outputs)].every(([key, path]) => canonical.get(key) === path)
}

export async function outputsCurrent(pairs) {
  for (const [current, expected] of pairs) {
    const bytes = await readOutput(current)
    if (bytes === undefined) return { ok: false, reason: "missing-output", output: current }
    if (!bytes.equals(await readFile(expected))) return { ok: false, reason: "stale-output", output: current }
  }
  return { ok: true }
}

async function filesUnder(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
}

async function readOutput(path) {
  try {
    return await readFile(path)
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined
    throw error
  }
}
