import type MarkdownIt from "markdown-it"
import type Token from "markdown-it/lib/token.mjs"

const colors = ["🔴🟥", "🟠🟧", "🟡🟨", "🟢🟩", "🔵🟦", "🟣🟪"]
const colorNames = ["red", "orange", "yellow", "green", "blue", "purple"]
export const imageFile = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp|ico)$/i
export const tagName = /^(?!\d+$)[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*$/u

// Keep newline counts for Split and review anchors. Don't interpret examples
// inside code fences, inline code, or math as the start of a hidden comment.
export function stripComments(source: string): string {
  if (!source.includes("%%")) return source
  const lines = source.split("\n")
  let fence = ""
  let hidden = false
  let start = -1
  const output = lines.map((line, index) => {
    if (fence) {
      const end = line.replace(/^(?:\s*>\s*)*/, "").trim()
      if (end.startsWith(fence) && [...end].every(ch => ch === fence[0])) fence = ""
      return line
    }
    if (!hidden) {
      const block = /^(?: {0,3}> ?)* {0,3}(`{3,}|~{3,}|\$\$)/.exec(line)
      if (block) {
        if (block[1] !== "$$" || !line.slice(block[0].length).includes("$$")) fence = block[1]
        return line
      }
      if (/^(?: {4}|\t)/.test(line)) return line
    }
    let result = ""
    for (let i = 0; i < line.length;) {
      if (line[i] === "\\") {
        if (!hidden) result += line.slice(i, i + 2)
        i += 2
      } else if (line.startsWith("%%", i)) {
        if (!hidden) start = index
        hidden = !hidden
        i += 2
      } else if (!hidden && (line[i] === "`" || line[i] === "$")) {
        const delim = line[i] === "$" ? "$" : /^`+/.exec(line.slice(i))![0]
        const end = line.indexOf(delim, i + delim.length)
        const next = end < 0 ? i + delim.length : end + delim.length
        result += line.slice(i, next)
        i = next
      } else {
        if (!hidden) result += line[i]
        i++
      }
    }
    return result
  })
  // An unfinished marker while typing must not blank the rest of the preview.
  if (hidden) return output.slice(0, start).concat(lines.slice(start)).join("\n")
  return output.join("\n")
}

function blockIds(tokens: Token[]) {
  for (let i = 1; i < tokens.length; i++) {
    const inline = tokens[i]
    if (inline.type !== "inline" || tokens[i - 1].type !== "paragraph_open") continue
    const match = /(?:^|\s)\^([\p{L}\p{N}-]+)$/u.exec(inline.content)
    if (!match) continue
    let target = tokens[i - 1]
    if (match.index === 0 && inline.content.startsWith("^")) {
      const close = tokens[i - 2]
      if (!close || close.nesting !== -1 || close.level !== target.level) continue
      let j = i - 3
      while (j >= 0 && tokens[j].level > close.level) j--
      if (j < 0 || tokens[j].nesting !== 1 || tokens[j].type === "heading_open") continue
      target = tokens[j]
      tokens[i - 1].hidden = tokens[i + 1].hidden = true
    }
    // A tight list omits paragraph tags, so attach the id to the list item.
    if (target.hidden && tokens[i - 2]?.type === "list_item_open") target = tokens[i - 2]
    target.attrSet("id", "^" + match[1])
    inline.content = inline.content.slice(0, match.index)
  }
}

function dimensions(token: Token, size: string) {
  const match = /^([1-9]\d{0,4})(?:x([1-9]\d{0,4}))?$/i.exec(size)
  if (!match) return false
  token.attrSet("width", match[1])
  if (match[2]) token.attrSet("height", match[2])
  return true
}

export function installObsidianSyntax(md: MarkdownIt) {
  md.core.ruler.before("block", "obsidian_comments", state => { state.src = stripComments(state.src) })
  md.core.ruler.before("inline", "obsidian_blocks", state => blockIds(state.tokens))

  md.inline.ruler.before("emphasis", "obsidian_highlight", (state, silent) => {
    const { pos, src } = state
    if (!src.startsWith("==", pos) || src[pos + 2] === "=" || src[pos - 1] === "=") return false
    let end = src.indexOf("==", pos + 2)
    let cursor = pos + 2
    while (end >= 0 && cursor < end) {
      if (src[cursor] === "\\") cursor += 2
      else if (src[cursor] === "`") {
        const run = /^`+/.exec(src.slice(cursor))![0]
        const close = src.indexOf(run, cursor + run.length)
        cursor = (close < 0 ? cursor : close) + run.length
      } else cursor++
      if (cursor > end) end = src.indexOf("==", cursor)
    }
    if (end <= pos + 2 || end + 2 > state.posMax) return false
    const body = src.slice(pos + 2, end)
    if (!body.trim()) return false
    if (!silent) {
      const color = colors.findIndex(pair => body.startsWith(pair.slice(0, 2)) || body.startsWith(pair.slice(2)))
      const open = state.push("mark_open", "mark", 1)
      open.attrSet("class", "obsidian-" + (colorNames[color] ?? "yellow"))
      const limit = state.posMax
      state.pos = pos + 2 + (color >= 0 ? 2 : 0)
      state.posMax = end
      state.src = src.slice(0, end)
      state.md.inline.tokenize(state)
      state.src = src
      state.posMax = limit
      state.push("mark_close", "mark", -1)
    }
    state.pos = end + 2
    return true
  })

  md.inline.ruler.before("emphasis", "obsidian_tag", (state, silent) => {
    const { src, pos } = state
    if (src[pos] !== "#" || ("linkLevel" in state && state.linkLevel) || (pos && !/[\s([{（【，。；]/.test(src[pos - 1]))) return false
    const tag = /^#([\p{L}\p{M}\p{N}_/-]+)/u.exec(src.slice(pos, state.posMax))?.[1]
    if (!tag || !tagName.test(tag)) return false
    if (!silent) {
      const token = state.push("obsidian_tag", "", 0)
      token.content = "#" + tag
    }
    state.pos += tag.length + 1
    return true
  })
  md.renderer.rules.obsidian_tag = (tokens, index) => {
    const tag = tokens[index].content
    return `<button type="button" class="obsidian-tag" data-tag="${tag.slice(1)}">${tag}</button>`
  }

  md.inline.ruler.before("image", "obsidian_embed", (state, silent) => {
    const { src, pos } = state
    if (!src.startsWith("![[", pos)) return false
    const end = src.indexOf("]]", pos + 3)
    if (end < 0 || end + 2 > state.posMax) return false
    const [target, size = ""] = src.slice(pos + 3, end).split("|").map(s => s.trim())
    if (!target || target.includes("\n")) return false
    if (!silent) {
      if (imageFile.test(target) && !/[:\\]/.test(target) && !target.startsWith("/")) {
        const token = state.push("image", "img", 0)
        token.attrSet("src", target)
        token.attrSet("alt", "")
        token.attrSet("data-obsidian-image", target)
        const alt = new state.Token("text", "", 0)
        alt.content = dimensions(token, size) ? target : size || target
        token.children = [alt]
      } else {
        const token = state.push("obsidian_embed", "", 0)
        token.content = target
      }
    }
    state.pos = end + 2
    return true
  })
  md.renderer.rules.obsidian_embed = (tokens, idx) => {
    const name = md.utils.escapeHtml(tokens[idx].content)
    return `<span class="obsidian-embed" data-obsidian-embed="${name}"><a class="wikilink" data-wikilink="${name}">${name}</a></span>`
  }

  md.core.ruler.after("inline", "obsidian_image_sizes", state => {
    for (const block of state.tokens) {
      for (const image of block.children ?? []) {
        if (image.type !== "image" || image.attrGet("data-obsidian-image")) continue
        const tail = image.children?.at(-1)
        if (tail?.type !== "text") continue
        const pipe = tail.content.lastIndexOf("|")
        if (pipe >= 0 && dimensions(image, tail.content.slice(pipe + 1))) tail.content = tail.content.slice(0, pipe)
      }
    }
  })
}
