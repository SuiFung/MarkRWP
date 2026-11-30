export const TOOLTIP_HOVER_DELAY_MS = 500

const TRIGGER_SELECTOR = "[data-tooltip]"
const INSET = 6

/** Install one tooltip for both React controls and controls rendered from Markdown. */
export function installControlTooltips(doc: Document): () => void {
  const win = doc.defaultView!
  const tooltip = doc.createElement("div")
  tooltip.id = "markside-control-tooltip"
  tooltip.className = "markside-control-tooltip"
  tooltip.setAttribute("role", "tooltip")
  tooltip.hidden = true
  doc.body.append(tooltip)

  let trigger: Element | null = null
  let timer: number | undefined

  function hide() {
    win.clearTimeout(timer)
    if (trigger && !tooltip.hidden) {
      const ids = (trigger.getAttribute("aria-describedby") ?? "").split(/\s+/)
        .filter(id => id && id !== tooltip.id)
      if (ids.length) trigger.setAttribute("aria-describedby", ids.join(" "))
      else trigger.removeAttribute("aria-describedby")
    }
    trigger = null
    tooltip.hidden = true
  }

  function show() {
    if (!trigger || !trigger.isConnected) return hide()
    const label = trigger.getAttribute("data-tooltip")?.trim()
    if (!label) return hide()
    tooltip.textContent = label
    tooltip.hidden = false
    const anchor = trigger.getBoundingClientRect()
    const box = tooltip.getBoundingClientRect()
    const left = anchor.left + (anchor.width - box.width) / 2
    const top = anchor.top - box.height - INSET
    tooltip.style.left = `${Math.max(INSET, Math.min(left, win.innerWidth - box.width - INSET))}px`
    tooltip.style.top = `${top >= INSET ? top : Math.min(anchor.bottom + INSET, win.innerHeight - box.height - INSET)}px`
    const ids = trigger.getAttribute("aria-describedby")
    trigger.setAttribute("aria-describedby", ids ? `${ids} ${tooltip.id}` : tooltip.id)
  }

  function findTrigger(event: Event) {
    return event.target instanceof Element ? event.target.closest(TRIGGER_SELECTOR) : null
  }

  function pointerOver(event: Event) {
    if ((event as PointerEvent).pointerType === "touch") return
    const next = findTrigger(event)
    if (next === trigger) return
    hide()
    if (!next) return
    trigger = next
    timer = win.setTimeout(show, TOOLTIP_HOVER_DELAY_MS)
  }

  function pointerOut(event: Event) {
    const next = (event as PointerEvent).relatedTarget
    if (trigger && (!(next instanceof Node) || !trigger.contains(next))) hide()
  }

  function focusIn(event: Event) {
    const next = findTrigger(event)
    if (!next?.matches(":focus-visible") || (next === trigger && !tooltip.hidden)) return
    hide()
    trigger = next
    show()
  }

  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  doc.addEventListener("pointerover", pointerOver, options)
  doc.addEventListener("pointerout", pointerOut, options)
  doc.addEventListener("pointerdown", hide, options)
  doc.addEventListener("focusin", focusIn, options)
  doc.addEventListener("focusout", hide, options)
  doc.addEventListener("keydown", event => {
    if (event.key === "Escape") hide()
  }, options)
  doc.addEventListener("scroll", hide, options)
  win.addEventListener("blur", hide, options)
  win.addEventListener("resize", hide, options)

  return () => {
    controller.abort()
    hide()
    tooltip.remove()
  }
}
