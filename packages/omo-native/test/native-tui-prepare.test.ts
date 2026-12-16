import { afterEach, describe, expect, test } from "bun:test"
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { ENGINE_PREPARED_STAMP, ensureEnginePrepared } from "../bin/lib/engine-prepare.js"
import { prepareNativeTui } from "../bin/lib/native-tui-patch.js"

const engine = resolve(import.meta.dir, "../../../node_modules/@code-yeongyu/senpi")
const roots: string[] = []

function engineCopy(): string {
  const root = mkdtempSync(join(tmpdir(), "myomo-tui-engine-"))
  roots.push(root)
  cpSync(join(engine, "package.json"), join(root, "package.json"))
  cpSync(join(engine, "dist", "bundle"), join(root, "dist", "bundle"), { recursive: true })
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe("myomo native TUI preparation", () => {
  test("#given a same-version stamp without the TUI patch #when prepared #then the real engine exposes the fork bindings", async () => {
    // given
    const root = engineCopy()
    writeFileSync(join(root, ENGINE_PREPARED_STAMP), "5.1.135\n")
    const warnings: string[] = []

    // when
    ensureEnginePrepared({
      senpiRoot: root,
      omoVersion: "5.1.135",
      reinstallCommand: "reinstall",
      report: (line: string) => warnings.push(line),
    })

    // then
    expect(warnings).toEqual([])
    const chunks = join(root, "dist", "bundle", "chunks")
    const keybindings = await import(pathToFileURL(join(chunks, "chunk-RHQGWMQX.js")).href)
    const terminal = await import(pathToFileURL(join(chunks, "chunk-ETU563JH.js")).href)
    expect(keybindings.KEYBINDINGS["app.session.new"].defaultKeys).toBe("ctrl+n")
    expect(keybindings.KEYBINDINGS["app.model.select"].defaultKeys).toEqual(["ctrl+l", "ctrl+m"])
    expect(keybindings.KEYBINDINGS["app.suspend"].defaultKeys).toBe("ctrl+shift+z")
    expect(keybindings.KEYBINDINGS["app.skill.mention"].defaultKeys).toBe("ctrl+/")
    expect(keybindings.KEYBINDINGS["app.fast.toggle"].defaultKeys).toBe("ctrl+shift+s")
    expect(keybindings.KEYBINDINGS["tui.editor.undo"].defaultKeys).toContain("ctrl+z")
    expect(terminal.matchesKey("\r", "enter")).toBe(true)
    expect(terminal.matchesKey("\r", "ctrl+m")).toBe(false)
    const manifest = readFileSync(join(root, "dist", "bundle", "runtime-manifest.json"), "utf8")
    prepareNativeTui(root)
    expect(readFileSync(join(root, "dist", "bundle", "runtime-manifest.json"), "utf8")).toBe(manifest)
  })

  test("#given an unsupported bundled engine #when prepared #then the launcher reports the missing myomo features", () => {
    // given
    const root = engineCopy()
    writeFileSync(join(root, "package.json"), JSON.stringify({ version: "9999.1.1" }))
    writeFileSync(join(root, ENGINE_PREPARED_STAMP), "5.1.135\n")
    const warnings: string[] = []

    // when
    ensureEnginePrepared({
      senpiRoot: root,
      omoVersion: "5.1.135",
      reinstallCommand: "reinstall",
      report: (line: string) => warnings.push(line),
    })

    // then
    expect(warnings.join("")).toContain("myomo TUI features are unavailable for Senpi 9999.1.1")
  })
})
