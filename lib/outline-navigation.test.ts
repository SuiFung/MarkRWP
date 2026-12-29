// @vitest-environment jsdom
import { expect, it, vi } from "vitest"
import { activeOutlineId, collectOutlineElements, navigateOutline } from "./outline-navigation"

function preview(html: string) {
  const root = document.createElement("div")
  root.innerHTML = html
  const headings = collectOutlineElements(root)
  headings.forEach((heading, index) => {
    heading.scrollIntoView = vi.fn()
    const rect = new DOMRect(0, index * 60, 200, 24)
    vi.spyOn(heading, "getClientRects").mockReturnValue(Object.assign([rect], { item: () => rect }))
    vi.spyOn(heading, "getBoundingClientRect").mockReturnValue(rect)
  })
  return { root, headings }
}

it("returns to the same heading after scrolling away and opens collapsed ancestors", () => {
  const { root, headings: [target] } = preview('<details><summary>A</summary><h2 id="标题">标题</h2></details>')
  expect(navigateOutline(root, root, "标题")).toBe(true)
  root.scrollTop = 800
  root.querySelector("details")!.open = false
  expect(navigateOutline(root, root, "标题")).toBe(true)
  expect(root.querySelector("details")!.open).toBe(true)
  expect(target.scrollIntoView).toHaveBeenCalledTimes(2)
})

it("fills empty and duplicate ids without taking a later heading's anchor", () => {
  const { root, headings } = preview('<h2>标题</h2><h3 id="标题">标题</h3><h4 id="标题">标题</h4><h5>!!!</h5>')
  expect(headings.map(h => h.id)).toEqual(["标题-1", "标题", "标题-2", "heading"])
  navigateOutline(root, root, "标题-2")
  expect(headings[2].scrollIntoView).toHaveBeenCalledOnce()
  expect(navigateOutline(root, root, "missing")).toBe(false)
})

it("holds a clicked last heading until scrolling resumes, then tracks all levels", () => {
  const { root } = preview("<h4>Intro</h4><h5>Middle</h5><h6>End</h6>")
  expect(activeOutlineId(root, root)).toBe("middle")
  navigateOutline(root, root, "end")
  expect(activeOutlineId(root, root)).toBe("end")
  root.scrollTop = 1
  expect(activeOutlineId(root, root)).toBe("middle")
})

it("ignores removed, hidden and embedded headings and discards stale targets on rerender", () => {
  const { root, headings } = preview('<h1>One</h1><h2 data-reload-removed>Old</h2><h3>Hidden</h3>')
  expect(headings).toHaveLength(2)
  vi.mocked(headings[1].getClientRects).mockReturnValue(Object.assign([], { item: () => null }))
  root.insertAdjacentHTML("beforeend", '<h2 id="embedded">Embedded</h2>')
  expect(activeOutlineId(root, root)).toBe("one")
  expect(navigateOutline(root, root, "embedded")).toBe(false)
  root.innerHTML = "<h1>Two</h1>"
  collectOutlineElements(root)
  expect(navigateOutline(root, root, "one")).toBe(false)
})
