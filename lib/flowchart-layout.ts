import type { ElkNode, ElkPoint, ElkShape } from "elkjs/lib/elk.bundled.js"
import { parse } from "pele"

import {
  compressFlowchartPoints, distributeFlowchartPorts, reconnectFlowchartRoutes,
  simplifyFlowchartRoutes, type FlowchartRoute, type RouteBox,
} from "./flowchart-routing"

type Engine = typeof import("./flowchart-layout-engine")
type Flowchart = Extract<ReturnType<typeof parse>, { type: "flowchart" }>
let enginePromise: Promise<Engine> | undefined

function loadEngine(): Promise<Engine> {
  const { markrwpImportFlowchartEngine } = globalThis as unknown as {
    markrwpImportFlowchartEngine: () => Promise<Engine>
  }
  enginePromise ??= markrwpImportFlowchartEngine().catch((error) => {
    enginePromise = undefined
    throw error
  })
  return enginePromise
}

const directions: Record<string, string> = { TB: "DOWN", TD: "DOWN", BT: "UP", LR: "RIGHT", RL: "LEFT" }
const coord = (value: number) => Number(value.toFixed(2))
const xy = (point: ElkPoint) => `${coord(point.x)},${coord(point.y)}`

function hasCycle(edges: { start: string; end: string }[]): boolean {
  const incoming = new Map<string, number>()
  const outgoing = new Map<string, string[]>()
  for (const { start, end } of edges) {
    incoming.set(start, incoming.get(start) ?? 0)
    incoming.set(end, (incoming.get(end) ?? 0) + 1)
    if (!outgoing.has(start)) outgoing.set(start, [])
    outgoing.get(start)!.push(end)
  }
  const ready = [...incoming].filter(([, count]) => count === 0).map(([id]) => id)
  for (let i = 0; i < ready.length; i++) {
    for (const target of outgoing.get(ready[i]) ?? []) {
      const remaining = incoming.get(target)! - 1
      incoming.set(target, remaining)
      if (remaining === 0) ready.push(target)
    }
  }
  return ready.length < incoming.size
}

function hasBranchOrMerge(edges: { start: string; end: string }[]): boolean {
  const sources = new Set<string>(), targets = new Set<string>()
  for (const { start, end } of edges) {
    if (sources.has(start) || targets.has(end)) return true
    sources.add(start)
    targets.add(end)
  }
  return false
}

function byDiagramId(svg: Element, selector: string): Map<string, Element> {
  return new Map([...svg.querySelectorAll(selector)].map((element) => [element.getAttribute("data-id")!, element]))
}

function bounds(rect: Element | null | undefined) {
  if (!rect || !rect.hasAttribute("width") || !rect.hasAttribute("height")) return null
  const x = Number(rect.getAttribute("x"))
  const y = Number(rect.getAttribute("y"))
  const width = Number(rect.getAttribute("width"))
  const height = Number(rect.getAttribute("height"))
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null
  return { x, y, width, height }
}

function laidOut(shape: ElkShape | undefined): shape is ElkShape & { x: number; y: number; width: number; height: number } {
  return !!shape && [shape.x, shape.y, shape.width, shape.height].every(Number.isFinite)
}

function startsAtEntry(layout: ElkNode, entries: Set<string>, direction: string): boolean {
  const horizontal = direction === "LEFT" || direction === "RIGHT"
  const reverse = direction === "UP" || direction === "LEFT"
  const positions = (layout.children ?? []).flatMap((node) => {
    if (!laidOut(node)) return []
    const position = horizontal ? node.x : node.y
    const size = horizontal ? node.width : node.height
    const leading = reverse ? -position - size : position
    return [{ id: node.id, leading, center: leading + size / 2, trailing: leading + size }]
  }).sort((a, b) => a.leading - b.leading)
  const first = positions[0]
  return !!first && positions.some((node) => entries.has(node.id) && node.center <= first.trailing)
}

function toward(from: ElkPoint, to: ElkPoint, distance: number): ElkPoint {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (!length) return from
  const t = Math.min(distance, length / 2) / length
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

function routedPath(points: ElkPoint[]): string {
  let path = `M${xy(points[0])}`
  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i]
    const before = toward(corner, points[i - 1], 8)
    const after = toward(corner, points[i + 1], 8)
    path += `L${xy(before)}Q${xy(corner)} ${xy(after)}`
  }
  return `${path}L${xy(points[points.length - 1])}`
}

function joinDistributedPorts(points: ElkPoint[], start: ElkPoint | undefined, end: ElkPoint | undefined): string {
  if (!start && !end) return routedPath(points)
  const last = points.length - 1
  const approach = (port: ElkPoint, original: ElkPoint, next: ElkPoint) => {
    // Keep a perpendicular exit from the node and join the existing track at a right angle.
    const along = port.x === original.x ? "x" : "y"
    const inset = {
      ...original,
      [along]: original[along] + Math.sign(next[along] - original[along]) * Math.min(18, Math.abs(next[along] - original[along]) / 3),
    }
    return [port, { ...port, [along]: inset[along] }, inset]
  }
  const first = start ? approach(start, points[0], points[1]) : [points[0]]
  const final = end ? approach(end, points[last], points[last - 1]).reverse() : [points[last]]
  return routedPath([...first, ...points.slice(1, last), ...final])
}

function straightenShortDeparture(points: ElkPoint[], source: ElkNode | undefined, ports: ElkPoint[]): ElkPoint[] {
  if (points.length < 4 || !laidOut(source)) return points
  const [start, turn, shift, next] = points
  const vertical = start.x === turn.x
  const outward = vertical ? "y" : "x"
  const across = vertical ? "x" : "y"
  const lead = turn[outward] - start[outward]
  const offset = shift[across] - start[across]
  if (start[across] !== turn[across] || turn[outward] !== shift[outward] ||
    shift[across] !== next[across] || Math.abs(lead) > 12 || !offset || Math.abs(offset) > 20 ||
    Math.sign(lead) !== Math.sign(next[outward] - shift[outward])) return points

  const sideStart = source[across]
  const sideSize = vertical ? source.width : source.height
  if (shift[across] < sideStart + 4 || shift[across] > sideStart + sideSize - 4) return points
  const low = Math.min(start[across], shift[across]) - 4
  const high = Math.max(start[across], shift[across]) + 4
  if (ports.some((port) => port !== start && Math.abs(port[outward] - start[outward]) < 0.05 &&
    port[across] >= low && port[across] <= high)) return points

  // Slide the exit along its existing side to meet the first clear straight run.
  return [{ ...start, [across]: shift[across] }, ...points.slice(3)]
}

const labelWords = new Intl.Segmenter(undefined, { granularity: "word" })
const labelGraphemes = new Intl.Segmenter()

function fitEdgeLabel(label: Element, rect: Element, box: NonNullable<ReturnType<typeof bounds>>, widthLimit: number,
  measurer: CanvasRenderingContext2D, fontFamily: string): NonNullable<ReturnType<typeof bounds>> {
  if (box.width <= widthLimit) return box
  const text = label.querySelector(":scope > text")
  const fontSize = Number(label.parentElement?.getAttribute("font-size"))
  if (!text || !fontSize || text.hasAttribute("style")) return box
  const spans = [...text.children]
  // Preserve rich text, whose styling and measurements belong to Pele.
  if (spans.some((span) => span.localName !== "tspan" || span.children.length ||
    span.getAttributeNames().some((name) => name !== "x" && name !== "y"))) return box
  const originalLines = (spans.length ? spans : [text]).map((line) => line.textContent ?? "")
  measurer.font = `${fontSize}px ${fontFamily}`
  const measure = (line: string) => measurer.measureText(line).width
  const padding = 12
  const limit = widthLimit - padding
  const lines = originalLines.flatMap((original) => {
    const words: string[] = []
    for (const { segment } of labelWords.segment(original)) {
      const last = words.length - 1
      if (last >= 0 && (/^[\p{Pe}\p{Pf}、。，：；？！,.!:;?]/u.test(segment) || /[\p{Ps}\p{Pi}]$/u.test(words[last]))) {
        words[last] += segment
      } else {
        words.push(segment)
      }
    }
    const parts = words.flatMap((word) => measure(word) <= limit
      ? [word] : Array.from(labelGraphemes.segment(word), ({ segment }) => segment))
    const wrap = (maxWidth: number) => {
      const wrapped: string[] = []
      let line = ""
      for (const part of parts) {
        const next = line + part
        if (line && measure(next.trimEnd()) > maxWidth) {
          wrapped.push(line.trimEnd())
          line = part.trimStart()
        } else {
          line = next.trimStart()
        }
      }
      return [...wrapped, line.trimEnd()]
    }
    const wrapped = wrap(limit)
    if (wrapped.length === 1) return wrapped
    const balancedWidth = Math.max(...parts.map(measure), measure(original) / wrapped.length + fontSize / 2)
    if (balancedWidth >= limit) return wrapped
    const balanced = wrap(balancedWidth)
    return balanced.length === wrapped.length ? balanced : wrapped
  })
  if (lines.length === originalLines.length) return box

  const center = box.x + box.width / 2
  const width = coord(Math.max(...lines.map(measure)) + padding)
  const lineHeight = Math.ceil(fontSize * 1.3)
  const height = 4 + fontSize + (lines.length - 1) * lineHeight
  const x = center - width / 2
  rect.setAttribute("x", String(coord(x)))
  rect.setAttribute("width", String(width))
  rect.setAttribute("height", String(height))
  text.replaceChildren(...lines.map((line, index) => {
    const span = text.ownerDocument.createElementNS(text.namespaceURI, "tspan")
    span.setAttribute("x", String(coord(center)))
    span.setAttribute("y", String(coord(box.y + 2 + fontSize * 0.85 + index * lineHeight)))
    span.textContent = line
    return span
  }))
  return { ...box, x, width, height }
}

function svgCoordinates(value: string | null | undefined): number[] {
  return value?.trim().split(/[,\s]+/).map(Number) ?? []
}

function peleRoutePoints(path: string): ElkPoint[] {
  const commands = [...path.matchAll(/([MLQ])([^MLQ]+)/g)]
  if (commands.map(([command]) => command).join("") !== path || commands[0]?.[1] !== "M") return []
  const points: ElkPoint[] = []
  for (const [, kind, value] of commands) {
    const coordinates = svgCoordinates(value)
    if (coordinates.length !== (kind === "Q" ? 4 : 2) || !coordinates.every(Number.isFinite)) return []
    // A rounded right angle's control point is the original orthogonal corner.
    points.push({ x: coordinates[0], y: coordinates[1] })
  }
  return points
}

function reconnectPeleLayout(model: Flowchart, markup: string): string {
  const svg = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement
  const [x, y, width, height] = svgCoordinates(svg.getAttribute("viewBox"))
  if (x !== 0 || y !== 0 || !(width > 0 && height > 0)) return markup
  const rectangles = new Map<string, RouteBox>()
  const obstacles = new Map<string, RouteBox>()
  for (const [id, node] of byDiagramId(svg, ".pele-node[data-id]")) {
    const [cx, cy] = svgCoordinates(node.getAttribute("transform")?.match(/^translate\(([^)]+)\)$/)?.[1])
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return markup
    const rect = bounds(node.querySelector(":scope > rect"))
    if (rect && node.classList.contains("pele-shape-rect")) {
      const box = { ...rect, x: cx + rect.x, y: cy + rect.y }
      rectangles.set(id, box)
      obstacles.set(id, box)
    } else if (node.classList.contains("pele-shape-diam")) {
      const corners = svgCoordinates(node.querySelector(":scope > polygon")?.getAttribute("points"))
      if (corners.length !== 8 || !corners.every(Number.isFinite)) return markup
      const xs = corners.filter((_, i) => i % 2 === 0), ys = corners.filter((_, i) => i % 2 === 1)
      obstacles.set(id, { x: cx + Math.min(...xs), y: cy + Math.min(...ys),
        width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) })
    } else return markup
  }
  const edgeElements = byDiagramId(svg, ".pele-edge[data-id]")
  const labelElements = byDiagramId(svg, ".pele-edge-label[data-id]")
  const paths = new Map<string, { line: Element; marker: Element | null }>()
  const routes = new Map<string, FlowchartRoute>()
  for (const { id, start, end, type, stroke, interpolate } of model.edges) {
    if (stroke === "invisible") continue
    if (!id || start === end || interpolate || (type !== "arrow_point" && type !== "arrow_open")) return markup
    const edge = edgeElements.get(id)
    const line = edge?.querySelector(":scope > path:first-child")
    if (!line) return markup
    const points = peleRoutePoints(line.getAttribute("d") ?? "")
    if (points.length < 2) return markup
    const marker = edge!.querySelector(":scope > path.pele-marker")
    if (marker) {
      const [mx, my] = svgCoordinates(marker.getAttribute("d")?.match(/^M([^A-Z]+)/)?.[1])
      if (!Number.isFinite(mx) || !Number.isFinite(my) || marker.hasAttribute("transform")) return markup
      points[points.length - 1] = { x: mx, y: my }
    }
    const route = compressFlowchartPoints(points)
    if (route.length < 2 || route.some((point, i) => i > 0 && point.x !== route[i - 1].x && point.y !== route[i - 1].y)) return markup
    paths.set(id, { line, marker })
    routes.set(id, { source: start, target: end, points: route, label: bounds(labelElements.get(id)?.querySelector(":scope > rect")) ?? undefined })
  }
  const updated = reconnectFlowchartRoutes(routes, rectangles, obstacles, { x, y, width, height })
  if (!updated) return markup
  let changed = false
  for (const [id, route] of updated) {
    const original = routes.get(id)!
    if (route === original) continue
    changed = true
    const { line, marker } = paths.get(id)!
    const points = [...route.points]
    if (marker) {
      const tip = points.at(-1)!, oldTip = original.points.at(-1)!
      marker.setAttribute("transform", `translate(${xy({ x: tip.x - oldTip.x, y: tip.y - oldTip.y })})`)
      points[points.length - 1] = toward(tip, points.at(-2)!, 7)
    }
    line.setAttribute("d", routedPath(points))
    if (route.label && original.label) {
      labelElements.get(id)?.setAttribute("transform", `translate(${xy({
        x: route.label.x - original.label.x, y: route.label.y - original.label.y,
      })})`)
    }
  }
  return changed ? new XMLSerializer().serializeToString(svg) : markup
}

export async function applyFlowchartLayout(code: string, markup: string, fontFamily = "sans-serif"): Promise<string> {
  if (!markup.startsWith('<svg') || !markup.includes('class="pele pele-flowchart"')) return markup
  const model = parse(code)
  if (model.type !== "flowchart" || model.nodes.size > 120 || model.edges.length > 240 || !model.edges.length) return markup
  const layout = await applyElkLayout(model, markup, fontFamily).catch(() => markup)
  return layout === markup ? reconnectPeleLayout(model, markup) : layout
}

// Keep Pele's SVG elements and styling while recomputing positions and paths.
async function applyElkLayout(model: Flowchart, markup: string, fontFamily: string): Promise<string> {
  const { nodes, subgraphs, edges } = model
  if (model.title) return markup
  const grouped = subgraphs.length > 0
  if (grouped) {
    const parents = new Map(subgraphs.flatMap((group) => group.nodes.map((id) => [id, group.id] as const)))
    if (!subgraphs.some((group) => group.dir) || !edges.some((edge) => parents.get(edge.start) !== parents.get(edge.end))) return markup
  }

  // Keep Pele's result for shapes and edge directives that cannot be moved intact.
  if (edges.some((edge) => !edge.id || edge.start === edge.end ||
    (edge.type !== "arrow_point" && edge.type !== "arrow_open") ||
    edge.stroke === "invisible" || (edge.length ?? 1) > 1 || edge.interpolate)) return markup

  const xml = new DOMParser().parseFromString(markup, "image/svg+xml")
  const svg = xml.documentElement
  if (svg.localName !== "svg") return markup
  const nodeElements = byDiagramId(svg, ".pele-node[data-id]")
  const groupElements = byDiagramId(svg, ".pele-cluster[data-id]")
  const edgeElements = byDiagramId(svg, ".pele-edge[data-id]")
  const labelElements = byDiagramId(svg, ".pele-edge-label[data-id]")
  if (nodeElements.size !== nodes.size || groupElements.size !== subgraphs.length || edgeElements.size !== edges.length) return markup

  const elements = new Map<string, ElkNode>()
  for (const [id, element] of nodeElements) {
    if (!element.classList.contains("pele-shape-rect")) return markup
    const box = bounds(element.querySelector(":scope > rect"))
    if (!box || Math.abs(box.x + box.width / 2) > 0.1 || Math.abs(box.y + box.height / 2) > 0.1) return markup
    elements.set(id, { id, width: box.width, height: box.height })
  }
  for (const group of subgraphs) {
    if (elements.has(group.id)) return markup
    elements.set(group.id, {
      id: group.id,
      children: [],
      layoutOptions: {
        ...(group.dir && directions[group.dir] ? { "elk.direction": directions[group.dir] } : {}),
        "elk.padding": "[top=32,left=18,bottom=18,right=18]",
      },
    })
  }
  const nested = new Set<string>()
  for (const group of subgraphs) {
    for (const id of group.nodes) {
      const child = elements.get(id)
      if (!child || nested.has(id) || id === group.id) return markup
      nested.add(id)
      elements.get(group.id)!.children!.push(child)
    }
  }
  const rootId = "__markrwp_flowchart_root"
  if (elements.has(rootId)) return markup
  const direction = directions[model.direction ?? "TB"] ?? "DOWN"
  const graph: ElkNode = {
    id: rootId,
    children: [...subgraphs.map(({ id }) => elements.get(id)!), ...[...nodes.keys()].map((id) => elements.get(id)!)].filter(({ id }) => !nested.has(id)),
    edges: [],
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": direction,
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.spacing.nodeNode": "30",
      "elk.layered.spacing.nodeNodeBetweenLayers": grouped ? "28" : "30",
      "elk.layered.mergeHierarchyEdges": "false",
      "elk.json.edgeCoords": "ROOT",
      "elk.json.shapeCoords": "ROOT",
      // Fix the tie-breaking seed so equally valid layouts are stable on reload.
      "elk.randomSeed": grouped ? "11" : "6",
      "elk.layered.cycleBreaking.strategy": grouped ? "BFS_NODE_ORDER" : "GREEDY",
      "elk.layered.nodePlacement.strategy": grouped ? "LINEAR_SEGMENTS" : "BRANDES_KOEPF",
      ...(grouped ? {} : { "elk.layered.nodePlacement.bk.fixedAlignment": "BALANCED" }),
    },
  }
  const ids = new Set([rootId, ...elements.keys()])
  let measurer: CanvasRenderingContext2D | null = null
  let relaidLabel = false
  for (const edge of edges) {
    const id = edge.id!
    if (ids.has(id) || !elements.has(edge.start) || !elements.has(edge.end) || !edgeElements.has(id)) return markup
    ids.add(id)
    const label = labelElements.get(id)
    const rect = label?.querySelector(":scope > rect")
    let box = bounds(rect)
    if (label && !box) return markup
    const sourceWidth = elements.get(edge.start)?.width
    const targetWidth = elements.get(edge.end)?.width
    if (label && rect && box && sourceWidth && targetWidth) {
      const limit = Math.max(72, Math.min(120, Math.min(sourceWidth, targetWidth) * 0.95))
      if (box.width > limit && typeof CanvasRenderingContext2D !== "undefined") {
        measurer ??= document.createElement("canvas").getContext("2d")
        if (measurer) {
          const fitted = fitEdgeLabel(label, rect, box, limit, measurer, fontFamily)
          relaidLabel ||= fitted !== box
          box = fitted
        }
      }
    }
    graph.edges!.push({
      id,
      sources: [edge.start],
      targets: [edge.end],
      ...(box ? { labels: [{
        width: box.width,
        height: box.height,
        text: edge.text,
        layoutOptions: { "elk.edgeLabels.inline": "true" },
      }] } : {}),
    })
  }

  if (!grouped && !relaidLabel && !hasCycle(edges) && !hasBranchOrMerge(edges)) return markup
  const { layoutFlowchart } = await loadEngine()
  let layout = await layoutFlowchart(graph)
  if (!grouped) {
    const arrows = edges.filter((edge) => edge.type === "arrow_point")
    const destinations = new Set(arrows.map((edge) => edge.end))
    const entries = new Set(arrows.map((edge) => edge.start).filter((id) => !destinations.has(id)))
    if (entries.size && !startsAtEntry(layout, entries, direction)) {
      // Preserve the existing layout when a true entry is already in its first layer.
      const entryLayout = await layoutFlowchart({
        ...graph,
        layoutOptions: { ...graph.layoutOptions, "elk.layered.cycleBreaking.strategy": "BFS_NODE_ORDER" },
      }).catch(() => null)
      if (entryLayout && startsAtEntry(entryLayout, entries, direction)) layout = entryLayout
    }
  }
  if (!layout.width || !layout.height) return markup
  const positioned = new Map<string, ElkNode>()
  const visit = (node: ElkNode) => {
    positioned.set(node.id, node)
    node.children?.forEach(visit)
  }
  visit(layout)
  for (const [id, element] of nodeElements) {
    const placement = positioned.get(id)
    if (!laidOut(placement)) return markup
    element.setAttribute("transform", `translate(${xy({ x: placement.x + placement.width / 2, y: placement.y + placement.height / 2 })})`)
  }
  for (const [id, element] of groupElements) {
    const placement = positioned.get(id)
    const rect = element.querySelector(":scope > rect")
    const label = element.querySelector(":scope > text.pele-cluster-label")
    const original = bounds(rect)
    if (!laidOut(placement) || !rect || !label || !original) return markup
    const x = Number(label.getAttribute("x")) + placement.x - original.x
    const y = Number(label.getAttribute("y")) + placement.y - original.y
    label.setAttribute("x", String(coord(x)))
    label.setAttribute("y", String(coord(y)))
    for (const key of ["x", "y", "width", "height"] as const) rect.setAttribute(key, String(coord(placement[key])))
  }
  const placedEdges = new Map(layout.edges?.map((edge) => [edge.id, edge]))
  const ports = new Map<string, ElkPoint[]>()
  if (!grouped) {
    for (const edge of layout.edges ?? []) {
      if (edge.sections?.length !== 1) continue
      const { startPoint, endPoint } = edge.sections[0]
      for (const [id, point] of [[edge.sources[0], startPoint], [edge.targets[0], endPoint]] as const) {
        if (!ports.has(id)) ports.set(id, [])
        ports.get(id)!.push(point)
      }
    }
  }
  const routes = new Map<string, FlowchartRoute>()
  for (const id of edgeElements.keys()) {
    const placed = placedEdges.get(id)
    const section = placed?.sections?.[0]
    if (!placed || !section || placed.sections?.length !== 1) return markup
    const { startPoint, endPoint, bendPoints = [] } = section
    let points = [startPoint, ...bendPoints, endPoint].filter((point, index, all) =>
      index === 0 || point.x !== all[index - 1].x || point.y !== all[index - 1].y)
    if (points.length < 2) return markup
    const source = placed.sources[0], target = placed.targets[0]
    if (!grouped) {
      points = straightenShortDeparture(points, positioned.get(source), ports.get(source) ?? [])
    }
    const label = placed.labels?.[0]
    routes.set(id, { source, target, points, label: laidOut(label) ? label : undefined })
  }
  const obstacles = new Map([...positioned]
    .flatMap(([id, box]) => nodeElements.has(id) && laidOut(box) ? [[id, box] as const] : []))
  if (!grouped) {
    simplifyFlowchartRoutes(routes, obstacles, { x: 0, y: 0, width: layout.width, height: layout.height })
  }
  const distributed = distributeFlowchartPorts(routes, obstacles)
  for (const [id, element] of edgeElements) {
    const route = routes.get(id)!
    const path = element.querySelector(":scope > path:first-child")
    if (!path) return markup
    const points = [...route.points]
    const endPoint = points[points.length - 1]
    const port = distributed.get(id)
    const marker = element.querySelector(":scope > path.pele-marker")
    if (marker) {
      const previous = points[points.length - 2]
      const angle = Math.atan2(endPoint.y - previous.y, endPoint.x - previous.x) * 180 / Math.PI
      marker.setAttribute("d", "M0,0L-8,-3.36L-8,3.36Z")
      marker.setAttribute("transform", `translate(${xy(port?.end ?? endPoint)}) rotate(${coord(angle)})`)
      points[points.length - 1] = toward(endPoint, previous, 7)
    }
    const lineEnd = points[points.length - 1]
    const movedEnd = port?.end && { x: lineEnd.x + port.end.x - endPoint.x, y: lineEnd.y + port.end.y - endPoint.y }
    path.setAttribute("d", joinDistributedPorts(points, port?.start, movedEnd))
    const label = labelElements.get(id)
    if (label) {
      const original = bounds(label.querySelector(":scope > rect"))
      const position = route.label
      if (!original || !laidOut(position)) return markup
      label.setAttribute("transform", `translate(${xy({ x: position.x - original.x, y: position.y - original.y })})`)
    }
  }
  svg.setAttribute("viewBox", `0 0 ${coord(layout.width)} ${coord(layout.height)}`)
  svg.setAttribute("width", String(coord(layout.width)))
  svg.setAttribute("height", String(coord(layout.height)))
  svg.setAttribute("data-markrwp-flowchart-layout", "elk")
  return new XMLSerializer().serializeToString(svg)
}
