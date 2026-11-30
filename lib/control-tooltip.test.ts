// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"
import { installControlTooltips } from "./control-tooltip"

let cleanup: (() => void) | undefined

afterEach(() => {
  cleanup?.()
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe("control tooltips", () => {
  it("waits 500ms for each hovered control, including dynamically added controls", () => {
    vi.useFakeTimers()
    cleanup = installControlTooltips(document)
    document.body.insertAdjacentHTML("beforeend", `
      <button data-tooltip="First" aria-describedby="existing">A</button>
      <button data-tooltip="Second">B</button>
    `)
    const [first, second] = document.querySelectorAll("button")
    const tooltip = document.querySelector<HTMLElement>("[role=tooltip]")!

    first.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }))
    vi.advanceTimersByTime(499)
    expect(tooltip.hidden).toBe(true)
    vi.advanceTimersByTime(1)
    expect(tooltip.textContent).toBe("First")
    expect(tooltip.hidden).toBe(false)
    expect(first.getAttribute("aria-describedby")).toBe(`existing ${tooltip.id}`)

    first.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: second }))
    second.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: first }))
    vi.advanceTimersByTime(499)
    expect(tooltip.hidden).toBe(true)
    expect(first.getAttribute("aria-describedby")).toBe("existing")
    vi.advanceTimersByTime(1)
    expect(tooltip.textContent).toBe("Second")
    expect(tooltip.hidden).toBe(false)
  })

  it("keeps a tooltip open as the pointer crosses the control's label and icon", () => {
    vi.useFakeTimers()
    cleanup = installControlTooltips(document)
    document.body.insertAdjacentHTML("beforeend",
      '<button data-tooltip="Heading"><span>H</span><svg aria-hidden="true"><path /></svg></button>')
    const label = document.querySelector("button span")!
    const icon = document.querySelector("button path")!
    const tooltip = document.querySelector<HTMLElement>("[role=tooltip]")!

    label.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }))
    vi.advanceTimersByTime(500)
    expect(tooltip.hidden).toBe(false)

    label.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: icon }))
    icon.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, relatedTarget: label }))
    expect(tooltip.hidden).toBe(false)
    expect(tooltip.textContent).toBe("Heading")
  })
})
