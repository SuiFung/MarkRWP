import { tagName } from "./obsidian-syntax"
import { isScalar, isSeq, parseDocument } from "yaml"

type FrontmatterValue = string | string[]

export interface ParsedFrontmatter {
  data: Record<string, FrontmatterValue>
  body: string
}

export function parseFrontmatter(content: string): ParsedFrontmatter {
  if (!content.startsWith("---")) return { data: {}, body: content }

  const closeIdx = content.indexOf("\n---", 3)
  if (closeIdx === -1) return { data: {}, body: content }

  const block = content.slice(3, closeIdx).trim()
  const body = content.slice(closeIdx + 4).replace(/^\n/, "")

  const data: Record<string, FrontmatterValue> = {}
  let currentKey: string | null = null
  let currentLines: string[] = []
  let scalarType: ">" | "|" | null = null // > = folded (spaces), | = literal (newlines)

  const flush = () => {
    if (!currentKey) return
    const joined =
      scalarType === ">"
        ? currentLines.join(" ").trim()
        : scalarType === "|"
          ? currentLines.join("\n").trim()
          : currentLines.join("\n").trim()
    data[currentKey] = joined
    if (!scalarType && /^(\[|-(?:\s|$))/.test(joined)) {
      const parsed = parseDocument(joined, { schema: "failsafe" })
      if (!parsed.errors.length && isSeq(parsed.contents)) {
        const items = parsed.contents.items.flatMap((item) => isScalar(item) ? [String(item.value ?? "")] : [])
        if (items.length === parsed.contents.items.length) data[currentKey] = items
      }
    }
  }

  for (const line of block.split("\n")) {
    const kv = line.match(/^([\p{L}\p{N}_][\p{L}\p{N}_\s-]*?)\s*:\s*(.*)$/u)
    if (kv) {
      flush()
      currentKey = kv[1].trim()
      const val = kv[2].trim()
      scalarType = val === ">" ? ">" : val === "|" ? "|" : null
      currentLines = scalarType ? [] : [val]
    } else if (currentKey && (line.startsWith("  ") || line.startsWith("\t") || (!scalarType && /^-\s/.test(line)))) {
      currentLines.push(line.trim())
    }
  }
  flush()

  return { data, body }
}

function propertyText(value: string) {
  if (/^(['"]).*\1$/.test(value)) {
    const parsed = parseDocument(value, { schema: "failsafe" })
    if (!parsed.errors.length && isScalar(parsed.contents)) return String(parsed.contents.value)
  }
  return value
}

export function propertyList(value?: FrontmatterValue) {
  return (Array.isArray(value) ? value : value ? propertyText(value).split(",") : [])
    .map(item => item.trim()).filter(Boolean)
}

export function noteClasses(value?: FrontmatterValue) {
  return propertyList(value).filter(name => /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(name))
}

function renderProperty(key: string, raw: string): string {
  const value = propertyText(raw)
  if (key === "tags") {
    const tag = value.replace(/^#/, "")
    if (tagName.test(tag)) return `<button type="button" class="obsidian-tag" data-tag="${tag}">#${tag}</button>`
  }
  const wiki = /^\[\[([^|\]]+)(?:\|([^\]]+))?\]\]$/.exec(value)
  if (wiki) return `<a class="wikilink" data-wikilink="${escHtml(wiki[1])}">${escHtml(wiki[2] || wiki[1])}</a>`
  if (LOCAL_FILE_PATH.test(value)) return `<a href="${escHtml(value)}">${escHtml(value)}</a>`
  if (raw === value && !["tags", "aliases", "cssclasses"].includes(key)) {
    if (/^(true|false)$/i.test(raw)) return `<input type="checkbox" disabled${/^true$/i.test(raw) ? " checked" : ""} aria-label="${escHtml(key)}">`
    if (/^-?\d+(?:\.\d+)?$/.test(raw)) return `<data value="${raw}">${raw}</data>`
    if (/^\d{4}-\d\d-\d\d(?:[T ]\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(raw))
      return `<time datetime="${raw}">${raw}</time>`
  }
  return escHtml(value).replace(/\n/g, "<br>")
}

// Relative paths such as `../../guide.md` and bare Markdown filenames such as
// `grill.md` link to the file; other values, including `example.com`, stay text.
const LOCAL_FILE_PATH = /^(?:\.{1,2}\/[^\s:]*|[^\s/:][^\s:]*\.(?:md|mdx|markdown))$/

export function renderFrontmatterHTML(data: Record<string, FrontmatterValue>, previousRoot?: ParentNode): string {
  if (!Object.keys(data).length) return ""
  const rows = Object.entries(data)
    .map(([k, v]) => {
      const renderText = (value: string) => renderProperty(k, value)
      if (k === "tags" && typeof v === "string" && v.includes(",")) v = propertyList(v)
      const valHTML = Array.isArray(v)
        ? v.length ? `<ul class="fm-list">${v.map((item) => `<li>${renderText(item)}</li>`).join("")}</ul>` : ""
        : renderText(v)
      return `<tr><td class="fm-key">${escHtml(k)}</td><td class="fm-val">${valHTML}</td></tr>`
    })
    .join("")
  const open = previousRoot?.querySelector(":scope > details.fm-properties[open]") ? " open" : ""
  return `<details class="fm-properties not-prose" data-source-line="1"${open}><summary>文档属性</summary><table class="fm-table not-prose"><tbody>${rows}</tbody></table></details>`
}

function escHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}
