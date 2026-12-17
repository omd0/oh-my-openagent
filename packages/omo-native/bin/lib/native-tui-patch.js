import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// Senpi owns these TUI actions and has no extension seam for its built-in tips.
// These anchors belong to the exact engine pinned by omo-native.
const ENGINE_VERSION = "2026.12.16-5"
const SNAPSHOT_SUFFIX = "-omo-native-tui6"
const TIPS_VISIBLE = 'this.options.tuiMode!=="fullscreen"&&this.settingsManager.getTipsEnabled()'

const patches = {
  "chunk-ETU563JH.js": [
    [
      "rawCtrl&&data===rawCtrl?!0:matchesKittySequence(data,codepoint,MODIFIERS.ctrl)",
      'key!=="m"&&rawCtrl&&data===rawCtrl?!0:matchesKittySequence(data,codepoint,MODIFIERS.ctrl)',
    ],
  ],
  "chunk-RHQGWMQX.js": [
    ['"app.session.new":{defaultKeys:[]', '"app.session.new":{defaultKeys:"ctrl+n"'],
    ['"app.model.select":{defaultKeys:"ctrl+l"', '"app.model.select":{defaultKeys:["ctrl+l","ctrl+m"]'],
    [
      '"app.suspend":{defaultKeys:process.platform==="win32"?[]:"ctrl+z"',
      '"app.suspend":{defaultKeys:process.platform==="win32"?[]:"ctrl+shift+z"',
    ],
    [
      'defaultKeys:process.platform==="win32"?"ctrl+z":windowsKeybindings?"alt+z":"ctrl+-"',
      'defaultKeys:process.platform==="win32"?"ctrl+z":windowsKeybindings?["ctrl+z","alt+z"]:["ctrl+z","ctrl+-"]',
    ],
    [
      '"app.history.search":{defaultKeys:"ctrl+r"',
      '"app.skill.mention":{defaultKeys:"ctrl+/",description:"Mention a skill"},"app.history.search":{defaultKeys:"ctrl+r"',
    ],
    [
      '"app.tools.expand":{defaultKeys:"ctrl+o"',
      '"app.fast.toggle":{defaultKeys:"ctrl+shift+s",description:"Toggle fast mode"},"app.tools.expand":{defaultKeys:"ctrl+o"',
    ],
  ],
  "chunk-YJHAOGZJ.js": [
    [
      "getTipsEnabled(){return this.settings.tips??!0}",
      'setTipsEnabled(enabled){this.globalSettings.tips=enabled,this.settings.tips=enabled,this.markModified("tips"),this.save()}getTipsEnabled(){return this.settings.tips??!0}',
    ],
  ],
  "chunk-HYXVUH3Y.js": [
    [
      'custom:(factory,options)=>this.withUIPrompt("custom",void 0,()=>ui.custom(factory,options))',
      'custom:(factory,options)=>options?.lifecycleAttention===false?ui.custom(factory,options):this.withUIPrompt("custom",void 0,()=>ui.custom(factory,options))',
    ],
    [
      'this.defaultEditor.onAction("app.model.select",()=>this.showModelSelector())',
      'this.defaultEditor.onAction("app.skill.mention",()=>{let editor=this.editor,cursor=editor.getCursor?.();if(!cursor||!editor.insertTextAtCursor||!editor.openAutocomplete)return;let line=editor.getText().split("\\n")[cursor.line]??"",left=line[cursor.col-1];editor.insertTextAtCursor(`${left&&!/\\s/.test(left)?" ":""}$skill:`);editor.openAutocomplete()}),this.defaultEditor.onAction("app.model.select",()=>this.showModelSelector())',
    ],
    [
      'this.defaultEditor.onAction("app.history.search",async()=>',
      'this.defaultEditor.onAction("app.fast.toggle",async()=>{try{await this.session.prompt("/fast")}catch(error3){this.showError(`Failed to toggle fast mode: ${error3 instanceof Error?error3.message:String(error3)}`)}}),this.defaultEditor.onAction("app.history.search",async()=>',
    ],
    [
      '{name:"model",description:"Select model (opens selector UI)"',
      '{name:"hide-tips",description:"Hide startup and working tips"},{name:"model",description:"Select model (opens selector UI)"',
    ],
    [
      'if(text6==="/model"||text6.startsWith("/model "))',
      'if(text6==="/hide-tips"){this.editor.setText(""),this.settingsManager.setTipsEnabled(!1),this.showStatus("Tips hidden");return}if(text6==="/model"||text6.startsWith("/model "))',
    ],
    [
      "function appendTipLine(container,tipLine){container.addChild(new Spacer(1));let tip=new Text(tipLine,1,0);return container.addChild(tip),tip}",
      "function appendTipLine(container,tipLine,visible){let spacer=new Spacer(1),tip=new Text(tipLine,1,0);return container.addChild({render:width=>visible()?[...spacer.render(width),...tip.render(width)]:[],invalidate:()=>tip.invalidate()}),tip}",
    ],
    [
      "function appendStartupHeader(container,header2,tipLine)",
      "function appendStartupHeader(container,header2,tipLine,visible)",
    ],
    ["appendTipLine(container,tipLine):void 0", "appendTipLine(container,tipLine,visible):void 0"],
    [
      "startupTips=resolveStartupTips({settings:this.settingsManager",
      'startupTips=this.options.tuiMode==="fullscreen"?void 0:resolveStartupTips({settings:this.settingsManager',
    ],
    [
      "appendStartupHeader(this.headerContainer,this.builtInHeader,tipLine)",
      `appendStartupHeader(this.headerContainer,this.builtInHeader,tipLine,()=>${TIPS_VISIBLE})`,
    ],
    [
      'appendTipLine(this.statusContainer,theme.fg("dim",workingTip.line))',
      `appendTipLine(this.statusContainer,theme.fg("dim",workingTip.line),()=>${TIPS_VISIBLE})`,
    ],
    [
      'appendTipLine(wrapper,theme.fg("dim",workingTip.line))',
      `appendTipLine(wrapper,theme.fg("dim",workingTip.line),()=>${TIPS_VISIBLE})`,
    ],
    [
      "resolveTurnWorkingTip(){return this.turnWorkingTip.resolve(",
      `resolveTurnWorkingTip(){if(!(${TIPS_VISIBLE}))return;return this.turnWorkingTip.resolve(`,
    ],
    [
      "ToolExecutionImages=class extends Container{constructor(onAsyncChange){super(),this.imagesKey=nextImagesKey++,this.resultGeneration=0",
      "ToolExecutionImages=class extends Container{constructor(onAsyncChange,getLabel){super(),this.getLabel=getLabel,this.imagesKey=nextImagesKey++,this.resultGeneration=0",
    ],
    [
      "this.addImageComponent(new Image(imageData,",
      'let label=this.getLabel();label&&this.addImageComponent(new Text(theme.fg("toolOutput",sanitizeTerminalLabel(label)),0,0)),this.addImageComponent(new Image(imageData,',
    ],
    [
      "this.images=new ToolExecutionImages(()=>{this.invalidateRenderCache(),this.ui.requestRender()})",
      'this.images=new ToolExecutionImages(()=>{this.invalidateRenderCache(),this.ui.requestRender()},()=>this.identity.toolName==="read"&&typeof this.args?.path==="string"?this.args.path:void 0)',
    ],
  ],
  "session-worker.js": [
    [
      "ToolExecutionImages=class extends Container{constructor(onAsyncChange){super(),this.imagesKey=nextImagesKey++,this.resultGeneration=0",
      "ToolExecutionImages=class extends Container{constructor(onAsyncChange,getLabel){super(),this.getLabel=getLabel,this.imagesKey=nextImagesKey++,this.resultGeneration=0",
    ],
    [
      "this.addImageComponent(new Image(imageData,",
      'let label=this.getLabel();label&&this.addImageComponent(new Text(theme.fg("toolOutput",sanitizeTerminalLabel(label)),0,0)),this.addImageComponent(new Image(imageData,',
    ],
    [
      "this.images=new ToolExecutionImages(()=>{this.invalidateRenderCache(),this.ui.requestRender()})",
      'this.images=new ToolExecutionImages(()=>{this.invalidateRenderCache(),this.ui.requestRender()},()=>this.identity.toolName==="read"&&typeof this.args?.path==="string"?this.args.path:void 0)',
    ],
  ],
}

export function prepareNativeTui(senpiRoot) {
  const manifest = join(senpiRoot, "package.json")
  if (!existsSync(manifest)) return
  const version = JSON.parse(readFileSync(manifest, "utf8")).version
  if (version !== ENGINE_VERSION) {
    if (existsSync(join(senpiRoot, "dist", "bundle", "runtime-manifest.json"))) {
      throw new Error(`myomo TUI features are unavailable for Senpi ${version}; expected ${ENGINE_VERSION}`)
    }
    return
  }

  const changes = Object.entries(patches).map(([name, replacements]) => {
    const path = join(senpiRoot, "dist", "bundle", "chunks", name)
    const source = readFileSync(path, "utf8")
    let patched = source
    for (const [before, after] of replacements) {
      if (patched.includes(after)) continue
      const start = patched.indexOf(before)
      if (start === -1 || patched.indexOf(before, start + before.length) !== -1) {
        throw new Error(`unsupported Senpi native TUI anchor in ${name}: ${before}`)
      }
      patched = patched.slice(0, start) + after + patched.slice(start + before.length)
    }
    return { path, source, patched }
  })
  for (const { path, source, patched } of changes) {
    if (source !== patched) writeFileSync(path, patched)
  }

  // The CLI reuses a snapshot by build ID and install path, not by chunk contents.
  const manifestPath = join(senpiRoot, "dist", "bundle", "runtime-manifest.json")
  if (!existsSync(manifestPath)) return
  const runtimeManifest = JSON.parse(readFileSync(manifestPath, "utf8"))
  if (runtimeManifest.buildId.endsWith(SNAPSHOT_SUFFIX)) return
  runtimeManifest.buildId = runtimeManifest.buildId.replace(/-omo-native-tui\d+$/, "") + SNAPSHOT_SUFFIX
  const tempPath = `${manifestPath}.${process.pid}.tmp`
  writeFileSync(tempPath, `${JSON.stringify(runtimeManifest, null, 2)}\n`)
  renameSync(tempPath, manifestPath)
}

export function nativeTuiPrepared(senpiRoot) {
  const manifestPath = join(senpiRoot, "dist", "bundle", "runtime-manifest.json")
  if (!existsSync(manifestPath)) return true
  return JSON.parse(readFileSync(manifestPath, "utf8")).buildId.endsWith(SNAPSHOT_SUFFIX)
}
