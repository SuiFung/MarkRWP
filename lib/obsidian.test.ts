// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { parseFrontmatter, renderFrontmatterHTML } from "./frontmatter"
import { md, sanitizeRenderedMarkdown } from "./markdown"
import { findTarget, selectNote } from "./obsidian-preview"
import { createVault, matchingFiles, splitTarget } from "./obsidian-vault"
import { resolveWikilinkCandidates } from "./url"

function render(source: string) {
  const root = document.createElement("div")
  root.innerHTML = sanitizeRenderedMarkdown(md.render(source))
  return root
}

describe("Obsidian reading syntax", () => {
  it("keeps hidden content out of headings, links, embeds and the visible line index", () => {
    const root = render("a%%private%%b\n\n%%\n# hidden\n![[private]]\n%%\n\n## Visible")
    expect(root.textContent?.trim()).toMatch(/^ab\s+Visible/)
    expect(root.querySelector("h1, .obsidian-embed")).toBeNull()
    expect(root.querySelector("h2")?.dataset.sourceLine).toBe("8")
  })

  it("keeps examples, escapes and incomplete comments literal", () => {
    const root = render("`%%inline%%`\n\n~~~md\n%%block%%\n==x== #tag\n~~~\n\n\\%%example\n\n## Text")
    expect(root.textContent).toContain("%%inline%%")
    expect(root.textContent).toContain("%%block%%")
    expect(root.querySelector("mark, .obsidian-tag")).toBeNull()
    expect(render("%%unfinished\n\n## Text").querySelector("h2")).not.toBeNull()
  })

  it.each(["🔴🟥", "🟠🟧", "🟡🟨", "🟢🟩", "🔵🟦", "🟣🟪"])("recognizes both color markers %s", pair => {
    const [circle, square] = [...pair]
    const marks = render(`==${circle}**重点**== ==${square}重点==`).querySelectorAll("mark")
    expect(marks[0].querySelector("strong")?.textContent).toBe("重点")
    expect(marks[0].className).toMatch(/^obsidian-/)
    expect(marks[1].className).toBe(marks[0].className)
    expect(marks[1].textContent).toBe("重点")
  })

  it("leaves unrelated emoji, code, links and plain text alone", () => {
    const root = render("==🎯 `a==b`== [#tag](url) #123 #2026年 #业务/收款 `#code`")
    expect(root.querySelector("mark")?.textContent).toBe("🎯 a==b")
    expect([...root.querySelectorAll(".obsidian-tag")].map(t => t.textContent)).toEqual(["#2026年", "#业务/收款"])
  })

  it("handles sized Wiki images and standard external image dimensions", () => {
    const root = render("![[图.png|240]] ![[图.png|320x180]] ![外图|300](https://example.org/a.png)")
    const imgs = root.querySelectorAll("img")
    expect(imgs[0].width).toBe(240)
    expect(imgs[0].hasAttribute("height")).toBe(false)
    expect([imgs[1].width, imgs[1].height]).toEqual([320, 180])
    expect([imgs[2].width, imgs[2].alt]).toEqual([300, "外图"])
    expect(root.querySelector(".markdown-image-row")).not.toBeNull()
  })

  it("retains embedded note and PDF options without creating an unsanitized frame", () => {
    const root = render("![[笔记#^id]] ![[文件.pdf#page=3&height=400]]")
    expect([...root.querySelectorAll<HTMLElement>("[data-obsidian-embed]")].map(e => e.dataset.obsidianEmbed))
      .toEqual(["笔记#^id", "文件.pdf#page=3&height=400"])
    expect(root.querySelector("iframe")).toBeNull()
  })

  it("keeps properties open during edits but starts a new document collapsed", () => {
    const root = document.createElement("div")
    const render = (previous?: HTMLElement) => {
      root.innerHTML = sanitizeRenderedMarkdown(renderFrontmatterHTML({ title: "Note" }, previous))
      return root.querySelector("details")!
    }
    const properties = render()
    expect(properties.open).toBe(false)
    properties.querySelector("summary")!.click()
    expect(render(root).open).toBe(true)
    expect(render().open).toBe(false)
  })

  it("renders typed Chinese properties, escaped tags and links in lists", () => {
    const { data } = parseFrontmatter('---\n金额: 12.5\n完成: false\n日期: 2026-01-02\nrelated: ["[[目标#标题|名称]]"]\ntags: [财务/核销, "<b>"]\n---\n')
    const root = document.createElement("div")
    root.innerHTML = sanitizeRenderedMarkdown(renderFrontmatterHTML(data))
    expect(root.querySelector("data")?.textContent).toBe("12.5")
    expect(root.querySelector("input:disabled")).not.toBeNull()
    expect(root.querySelector("time")?.textContent).toBe("2026-01-02")
    expect(root.querySelector("a")?.dataset.wikilink).toBe("目标#标题")
    expect(root.querySelector(".obsidian-tag")?.textContent).toBe("#财务/核销")
    expect(root.querySelector("b")).toBeNull()
  })
})

describe("Obsidian navigation and embeds", () => {
  it.each([
    ["正文 ^id", "p"],
    ["> 引用\n\n^id", "blockquote"],
    ["- 一\n- 二\n\n^id", "ul"],
    ["1. 甲 ^id\n2. 乙", "li"],
  ])("anchors and selects %s", (source, tag) => {
    const root = render(source)
    expect(findTarget(root, "^id")?.tagName.toLowerCase()).toBe(tag)
    expect(root.textContent).not.toContain("^id")
    const block = selectNote(source + "\n\n排除", "^id")!
    expect(block.firstElementChild?.tagName.toLowerCase()).toBe(tag)
    expect(block.textContent).not.toContain("排除")
  })

  it("selects a heading with punctuation and stops at the next peer", () => {
    const source = "# A\n\n## 1. 范围（试行）\n\n正文\n\n### 子章节\n\n明细\n\n## B\n\n排除"
    const section = selectNote(source, "1. 范围（试行）")!
    expect(section.textContent).toContain("明细")
    expect(section.textContent).not.toContain("排除")
    expect(selectNote(source, "missing")).toBeNull()
    expect(selectNote(source, "")?.textContent).toContain("排除")
  })

  it("splits fragments before adding an extension and avoids duplicate extensions", () => {
    expect(splitTarget("子目录/文档.md#^行")).toEqual({ path: "子目录/文档.md", fragment: "^行" })
    expect(splitTarget("#标题")).toEqual({ path: "", fragment: "标题" })
    expect(resolveWikilinkCandidates("file:///docs/a.md", "b.md")).toEqual(["file:///docs/b.md"])
  })

  it("does not guess between duplicate note names", () => {
    const paths = ["first/Note.md", "other/note.md", "MyNote.md"].map(path => ({ path }))
    expect(matchingFiles(paths, "note")).toEqual(paths.slice(0, 2))
    expect(matchingFiles(paths, "first/Note")).toEqual([paths[0]])
  })

  it("limits automatic embedded reads to the active directory without vault access", async () => {
    const vault = createVault(null, new AbortController().signal)
    expect(vault.canEmbed("file:///docs/test.md", "../private")).toBe(false)
    expect(vault.canEmbed("file:///docs/test.md", "sub/note")).toBe(true)
    expect(await vault.resolve("https://example.org/", "file")).toEqual([])
    expect(await vault.resolve("file:///docs/test.md", "https://example.org/x.pdf")).toEqual([])
  })
})
