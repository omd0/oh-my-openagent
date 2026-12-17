import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { prepareNativeTui } from "../bin/lib/native-tui-patch.js"

const roots: string[] = []
const pinnedChunkAnchors = {
  "chunk-ETU563JH.js": ["rawCtrl&&data===rawCtrl?!0:matchesKittySequence(data,codepoint,MODIFIERS.ctrl)"],
  "chunk-RHQGWMQX.js": [
    '"app.session.new":{defaultKeys:[]',
    '"app.model.select":{defaultKeys:"ctrl+l"',
    '"app.suspend":{defaultKeys:process.platform==="win32"?[]:"ctrl+z"',
    'defaultKeys:process.platform==="win32"?"ctrl+z":windowsKeybindings?"alt+z":"ctrl+-"',
    '"app.history.search":{defaultKeys:"ctrl+r"',
    '"app.tools.expand":{defaultKeys:"ctrl+o"',
  ],
  "chunk-YJHAOGZJ.js": ["getTipsEnabled(){return this.settings.tips??!0}"],
  "chunk-HYXVUH3Y.js": [
    'custom:(factory,options)=>this.withUIPrompt("custom",void 0,()=>ui.custom(factory,options))',
    'this.defaultEditor.onAction("app.model.select",()=>this.showModelSelector())',
    'this.defaultEditor.onAction("app.history.search",async()=>',
    '{name:"model",description:"Select model (opens selector UI)"',
    'if(text6==="/model"||text6.startsWith("/model "))',
    "function appendTipLine(container,tipLine){container.addChild(new Spacer(1));let tip=new Text(tipLine,1,0);return container.addChild(tip),tip}",
    "function appendStartupHeader(container,header2,tipLine)",
    "appendTipLine(container,tipLine):void 0",
    "startupTips=resolveStartupTips({settings:this.settingsManager",
    "appendStartupHeader(this.headerContainer,this.builtInHeader,tipLine)",
    'appendTipLine(this.statusContainer,theme.fg("dim",workingTip.line))',
    'appendTipLine(wrapper,theme.fg("dim",workingTip.line))',
    "resolveTurnWorkingTip(){return this.turnWorkingTip.resolve(",
    "ToolExecutionImages=class extends Container{constructor(onAsyncChange){super(),this.imagesKey=nextImagesKey++,this.resultGeneration=0",
    "this.addImageComponent(new Image(imageData,",
    "this.images=new ToolExecutionImages(()=>{this.invalidateRenderCache(),this.ui.requestRender()})",
  ],
  "session-worker.js": [
    "ToolExecutionImages=class extends Container{constructor(onAsyncChange){super(),this.imagesKey=nextImagesKey++,this.resultGeneration=0",
    "this.addImageComponent(new Image(imageData,",
    "this.images=new ToolExecutionImages(()=>{this.invalidateRenderCache(),this.ui.requestRender()})",
  ],
}

function createEngine(): string {
  const root = mkdtempSync(join(tmpdir(), "omo-native-tui-"))
  roots.push(root)
  const chunks = join(root, "dist", "bundle", "chunks")
  mkdirSync(chunks, { recursive: true })
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "2026.12.16-5" }))
  writeFileSync(
    join(root, "dist", "bundle", "runtime-manifest.json"),
    JSON.stringify({ buildId: "senpi-build-omo-native-tui5" }),
  )
  for (const [name, anchors] of Object.entries(pinnedChunkAnchors)) {
    writeFileSync(join(chunks, name), anchors.join("\n"))
  }
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe("native TUI image path labels", () => {
  test("passes only the read path and paints its sanitized text before inline images", () => {
    const root = createEngine()

    prepareNativeTui(root)

    for (const name of ["chunk-HYXVUH3Y.js", "session-worker.js"]) {
      const chunk = readFileSync(join(root, "dist", "bundle", "chunks", name), "utf8")
      expect(chunk).toContain("constructor(onAsyncChange,getLabel)")
      expect(chunk).toContain(
        'this.identity.toolName==="read"&&typeof this.args?.path==="string"?this.args.path:void 0',
      )
      expect(chunk).toContain('new Text(theme.fg("toolOutput",sanitizeTerminalLabel(label)),0,0)')
      expect(chunk).toContain("let label=this.getLabel();label&&this.addImageComponent")
    }

    const manifest = JSON.parse(readFileSync(join(root, "dist", "bundle", "runtime-manifest.json"), "utf8"))
    expect(manifest.buildId).toBe("senpi-build-omo-native-tui6")
  })

  test("keeps preparation idempotent after updating the snapshot", () => {
    const root = createEngine()
    prepareNativeTui(root)
    const chunkPath = join(root, "dist", "bundle", "chunks", "session-worker.js")
    const patched = readFileSync(chunkPath, "utf8")

    expect(() => prepareNativeTui(root)).not.toThrow()
    expect(readFileSync(chunkPath, "utf8")).toBe(patched)
    expect(patched.match(/new Text\(theme\.fg\("toolOutput",sanitizeTerminalLabel\(label\)\),0,0\)/g)).toHaveLength(1)
  })

  test("rejects an unsupported pinned bundle anchor", () => {
    const root = createEngine()
    const chunkPath = join(root, "dist", "bundle", "chunks", "session-worker.js")
    writeFileSync(chunkPath, "unsupported Senpi image renderer")

    expect(() => prepareNativeTui(root)).toThrow("unsupported Senpi native TUI anchor in session-worker.js")
  })
})
