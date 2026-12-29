import { slug } from "github-slugger"
import { resolveActiveOutlineHeading } from "./headings"
import { revealTarget } from "./obsidian-preview"

// Use the same set of headings for the menu, navigation and scroll tracking.
// Headings inserted later by embedded notes belong to a different document.
interface Outline {
  elements: Map<string, HTMLElement>
  selection?: { id: string; scrollTop: number }
}
const outlines = new WeakMap<HTMLElement, Outline>()

export function collectOutlineElements(root: HTMLElement) {
  const headings = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"))
    .filter(el => !el.closest("[data-reload-removed]"))
  const reserved = new Set(Array.from(root.querySelectorAll("[id]"), el => el.id))
  const elements = new Map<string, HTMLElement>()
  for (const heading of headings) {
    // Raw HTML can omit or repeat ids. Keep subsequent Markdown anchors intact.
    if (!heading.id || elements.has(heading.id)) {
      const base = heading.id || slug(heading.textContent?.trim() ?? "") || "heading"
      let id = base
      for (let i = 1; reserved.has(id); i++) id = base + "-" + i
      heading.id = id
      reserved.add(id)
    }
    elements.set(heading.id, heading)
  }
  outlines.set(root, { elements })
  return headings
}

export function navigateOutline(root: HTMLElement, scroller: HTMLElement, id: string) {
  const outline = outlines.get(root)
  const target = outline?.elements.get(id)
  if (!outline || !target || !root.contains(target)) return false
  // Assigning the same fragment twice does not scroll Chrome a second time.
  revealTarget(target)
  outline.selection = { id, scrollTop: scroller.scrollTop }
  return true
}

export function activeOutlineId(root: HTMLElement, scroller: HTMLElement) {
  const outline = outlines.get(root)
  if (!outline) return null
  // The final headings may never reach the reading line. Keep the clicked
  // heading highlighted until the reader moves away.
  const selected = outline.selection
  if (selected && selected.scrollTop === scroller.scrollTop &&
      outline.elements.get(selected.id)?.getClientRects().length) return selected.id
  outline.selection = undefined
  const threshold = scroller.getBoundingClientRect().top + 80
  const positions = []
  for (const [id, heading] of outline.elements) {
    const rect = heading.getClientRects()[0]
    if (!rect) continue
    positions.push({ id, top: rect.top })
    if (rect.top > threshold) break
  }
  return resolveActiveOutlineHeading(positions, threshold)
}
