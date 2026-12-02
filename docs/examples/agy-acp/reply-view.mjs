import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const globalPackages = resolve(dirname(process.execPath), "../lib/node_modules/omo-ai");
const tuiPath = require.resolve("@earendil-works/pi-tui", { paths: [globalPackages] });
const { Markdown } = await import(pathToFileURL(tuiPath).href);

export function replyMarkdown(text, theme, padding = 1) {
  const colors = Object.fromEntries([
    "heading", "link", "linkUrl", "code", "codeBlock", "codeBlockBorder",
    "quote", "quoteBorder", "hr", "listBullet",
  ].map((key) => [key, (value) => theme.fg(`md${key[0].toUpperCase()}${key.slice(1)}`, value)]));
  return new Markdown(text, padding, 0, {
    ...colors,
    bold: (text) => theme.bold(text),
    italic: (text) => theme.italic(text),
    strikethrough: (text) => theme.strikethrough(text),
    underline: (text) => theme.underline(text),
  });
}
