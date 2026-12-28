import { slug } from "github-slugger"
import type { DirectoryEntry } from "./directory-catalog"
import { parseFrontmatter, propertyList } from "./frontmatter"
import { installImageViewers } from "./mermaid"
import { normalizeHeadingLinks } from "./headings"
import { addDefaultDetailsSummaries, md, sanitizeRenderedMarkdown } from "./markdown"
import { createVault, noteFile, splitTarget, type Vault } from "./obsidian-vault"
import { resolveDocumentLinkHref, resolveImageSrc } from "./url"

const origins = new WeakMap<Element, string>()
const vaults = new WeakMap<HTMLElement, Vault>()
const headingSelector = "h1,h2,h3,h4,h5,h6"

export function findTarget(root: ParentNode, fragment: string): HTMLElement | undefined {
  const ids = Array.from(root.querySelectorAll<HTMLElement>("[id]"))
  const exact = ids.find(el => el.id === fragment)
  if (exact || fragment.startsWith("^")) return exact
  const headings = ids.filter(el => el.matches(headingSelector))
  const canonical = slug(fragment)
  return headings.find(el => el.id === canonical) ??
    headings.find(el => el.textContent?.trim() === fragment)
}

export function revealTarget(target: HTMLElement) {
  for (let parent = target.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true
  }
  target.scrollIntoView({ block: "start" })
}

export function selectNote(source: string, fragment: string) {
  // An inert template avoids loading images from unrelated sections.
  const template = document.createElement("template")
  template.innerHTML = sanitizeRenderedMarkdown(md.render(parseFrontmatter(source).body))
  const body = template.content
  if (!fragment) return body
  const start = findTarget(body, fragment)
  if (!start) return null
  const selected = document.createDocumentFragment()
  if (!start.matches(headingSelector)) {
    selected.append(start)
    return selected
  }
  const level = Number(start.tagName[1])
  let node: Element | null = start
  while (node) {
    if (node !== start && node.matches(headingSelector) && Number(node.tagName[1]) <= level) break
    const next: Element | null = node.nextElementSibling
    selected.append(node)
    node = next
  }
  return selected
}

function linkTo(url: string, text: string) {
  const link = document.createElement("a")
  link.href = url
  link.textContent = text
  return link
}

function destination(url: string, fragment: string) {
  return fragment ? url + "#" + encodeURIComponent(fragment) : url
}

function showChoices(anchor: HTMLElement, urls: string[], fragment: string) {
  const choices = document.createElement("span")
  choices.className = "obsidian-choices"
  for (const url of urls) choices.append(linkTo(destination(url, fragment), decodeURIComponent(new URL(url).pathname)))
  anchor.after(choices)
}

export async function navigateWiki(root: HTMLElement, link: HTMLAnchorElement, fileUrl: string, open: (url: string) => Promise<void>) {
  const base = origins.get(link) ?? fileUrl
  const { path, fragment } = splitTarget(link.dataset.wikilink ?? "")
  const vault = vaults.get(root)
  if (!vault) return false
  if (link.nextElementSibling?.classList.contains("obsidian-choices")) {
    link.nextElementSibling.remove()
    return true
  }
  const urls = path ? await vault.resolve(base, path) : [base]
  if (!root.contains(link)) return true
  if (urls.length > 1) {
    showChoices(link, urls, fragment)
    return true
  }
  if (!urls.length) return false
  if (urls[0] !== fileUrl) {
    await open(destination(urls[0], fragment))
    return true
  }
  const target = fragment ? findTarget(root, fragment) : root
  if (!target) return false
  revealTarget(target)
  return true
}

function pdfViewer(url: string, fragment: string, label: string) {
  const options = new URLSearchParams(fragment)
  const page = Number(options.get("page"))
  const height = Number(options.get("height"))
  const frame = document.createElement("iframe")
  frame.title = label
  frame.loading = "lazy"
  frame.height = String(Number.isInteger(height) && height > 0 ? Math.min(height, 5000) : 500)
  frame.src = url + (Number.isSafeInteger(page) && page > 0 ? "#page=" + page : "")
  return frame
}

export function installObsidianPreview(root: HTMLElement, fileUrl: string, source: string, entry: DirectoryEntry | null,
  reload: number, cssClasses: string[], enhance: (container: HTMLElement) => () => void) {
  const controller = new AbortController()
  const { signal } = controller
  const vault = createVault(entry, signal)
  vaults.set(root, vault)
  const cleanups: Array<() => void> = []
  const classes = cssClasses.filter(name => !root.classList.contains(name))
  root.classList.add(...classes)
  // Keep circular or exponentially branching note graphs bounded.
  let count = 0

  async function load(container: HTMLElement, base: string, chain: string[]) {
    const images = container.querySelectorAll<HTMLImageElement>("img[data-obsidian-image]")
    for (const image of images) {
      const name = image.dataset.obsidianImage!
      const retry = async () => {
        const urls = await vault.resolve(base, name)
        if (signal.aborted || !root.contains(image)) return
        if (urls.length === 1) {
          const src = resolveImageSrc(urls[0], base, reload)
          if (src !== image.src) {
            image.src = src
            // The failed relative URL removed the original viewer.
            if (!image.closest(".image-viewer") && image.parentElement)
              cleanups.push(installImageViewers(image.parentElement))
          }
        } else if (urls.length > 1) showChoices(image, urls, "")
      }
      if (image.complete && !image.naturalWidth) void retry()
      else image.addEventListener("error", retry, { once: true, signal })
    }
    const slots = [...container.querySelectorAll<HTMLElement>("[data-obsidian-embed]")]
    for (const slot of slots) {
      if (signal.aborted) return
      const target = slot.dataset.obsidianEmbed!
      const { path, fragment } = splitTarget(target)
      if ((!path && !fragment) || !vault.canEmbed(base, path)) continue
      if (chain.length >= 6 || (chain.length > 1 && count >= 80)) continue
      count++
      const urls = path ? await vault.resolve(base, path) : [base]
      if (signal.aborted || !root.contains(slot) || urls.length !== 1) continue
      const url = urls[0]
      const key = destination(url, fragment)
      if (chain.includes(key)) continue
      const header = linkTo(key, target)
      if (url === fileUrl && fragment) {
        header.dataset.wikilink = "#" + fragment
      }
      if (/\.pdf$/i.test(url)) {
        const pdf = pdfViewer(url, fragment, path)
        header.href = pdf.src
        slot.replaceChildren(header, pdf)
        continue
      }
      if (!noteFile.test(url)) continue
      const text = url === fileUrl ? source : await vault.read(url)
      if (text === null || signal.aborted || !root.contains(slot)) continue
      const content = selectNote(text, fragment)
      if (!content) continue
      const body = document.createElement("section")
      body.className = "obsidian-note"
      body.append(content)
      addDefaultDetailsSummaries(body)
      normalizeHeadingLinks(body)
      for (const el of body.querySelectorAll("[data-source-line]")) el.removeAttribute("data-source-line")
      // Embedded headings must not shadow the host document's anchors.
      const prefix = "obsidian-" + count + "-"
      for (const el of body.querySelectorAll<HTMLElement>("[id]")) el.id = prefix + el.id
      for (const a of body.querySelectorAll<HTMLAnchorElement>("a")) {
        origins.set(a, url)
        const href = a.getAttribute("href")
        if (href) a.href = resolveDocumentLinkHref(href, url)
      }
      for (const img of body.querySelectorAll<HTMLImageElement>("img[src]")) {
        img.src = resolveImageSrc(img.getAttribute("src")!, url, reload)
      }
      slot.replaceChildren(header, body)
      cleanups.push(enhance(body))
      await load(body, url, [...chain, key])
    }
  }

  void load(root, fileUrl, [fileUrl])
  installTagSearch(root, source, fileUrl, vault, signal)
  return () => {
    controller.abort()
    vaults.delete(root)
    root.classList.remove(...classes)
    cleanups.forEach(dispose => dispose())
  }
}

function hasTag(text: string, name: string) {
  const { data, body } = parseFrontmatter(text)
  const matches = (value: string) => {
    const tag = value.replace(/^#/, "").toLowerCase()
    return tag === name || tag.startsWith(name + "/")
  }
  if (propertyList(data.tags).some(matches)) return true
  if (!body.toLowerCase().includes("#" + name)) return false
  return md.parse(body, {}).some(token => token.children?.some(t => t.type === "obsidian_tag" && matches(t.content)))
}

function installTagSearch(root: HTMLElement, source: string, url: string, vault: Vault, signal: AbortSignal) {
  let results: HTMLElement | undefined
  root.addEventListener("click", async event => {
    const button = event.target instanceof Element && event.target.closest<HTMLElement>(".obsidian-tag[data-tag]")
    if (!button) return
    const same = results?.previousElementSibling === button && results?.isConnected
    results?.remove()
    if (same) return
    const name = button.dataset.tag!.toLowerCase()
    const list = document.createElement("span")
    results = list
    list.className = "obsidian-choices"
    list.setAttribute("role", "status")
    const status = document.createElement("span")
    status.textContent = "#" + name + " …"
    list.append(status)
    button.after(list)
    if (hasTag(source, name)) {
      const current = document.createElement("strong")
      current.textContent = decodeURIComponent(new URL(url).pathname.split("/").at(-1)!)
      list.append(current)
    }
    for (const file of await vault.files()) {
      if (signal.aborted || !list.isConnected) return
      if (file.url === url || !noteFile.test(file.url)) continue
      try {
        const text = await (await file.handle.getFile()).text()
        if (hasTag(text, name)) list.append(linkTo(file.url, file.path))
      } catch {
        // A file may be moved or become inaccessible during a vault search.
        continue
      }
    }
    status.textContent = "#" + name + " · " + (list.childElementCount - 1)
  }, { signal })
}
