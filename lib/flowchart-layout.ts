import type { ElkNode, ElkPoint, ElkShape } from "elkjs/lib/elk.bundled.js"
import { parse } from "pele"

type Engine = typeof import("./flowchart-layout-engine")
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

// Keep Pele's SVG elements and styling while recomputing positions and paths
// for cross-group flowcharts and cycles.
export async function applyFlowchartLayout(code: string, markup: string): Promise<string> {
  if (!markup.startsWith('<svg') || !markup.includes('class="pele pele-flowchart"')) return markup
  const model = parse(code)
  if (model.type !== "flowchart") return markup
  const { nodes, subgraphs, edges } = model
  if (model.title || nodes.size > 120 || edges.length > 240 || !edges.length) return markup
  const grouped = subgraphs.length > 0
  if (grouped) {
    const parents = new Map(subgraphs.flatMap((group) => group.nodes.map((id) => [id, group.id] as const)))
    if (!subgraphs.some((group) => group.dir) || !edges.some((edge) => parents.get(edge.start) !== parents.get(edge.end))) return markup
  } else if (!hasCycle(edges)) return markup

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
  const graph: ElkNode = {
    id: rootId,
    children: [...subgraphs.map(({ id }) => elements.get(id)!), ...[...nodes.keys()].map((id) => elements.get(id)!)].filter(({ id }) => !nested.has(id)),
    edges: [],
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": directions[model.direction ?? "TB"] ?? "DOWN",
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
  for (const edge of edges) {
    const id = edge.id!
    if (ids.has(id) || !elements.has(edge.start) || !elements.has(edge.end) || !edgeElements.has(id)) return markup
    ids.add(id)
    const label = labelElements.get(id)
    const box = bounds(label?.querySelector(":scope > rect"))
    if (label && !box) return markup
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

  const { layoutFlowchart } = await loadEngine()
  const layout = await layoutFlowchart(graph)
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
  for (const [id, element] of edgeElements) {
    const placed = placedEdges.get(id)
    const section = placed?.sections?.[0]
    const path = element.querySelector(":scope > path:first-child")
    if (!section || placed?.sections?.length !== 1 || !path) return markup
    const { startPoint, endPoint, bendPoints = [] } = section
    const points = [startPoint, ...bendPoints, endPoint].filter((point, index, all) =>
      index === 0 || point.x !== all[index - 1].x || point.y !== all[index - 1].y)
    if (points.length < 2) return markup
    const marker = element.querySelector(":scope > path.pele-marker")
    if (marker) {
      const previous = points[points.length - 2]
      const angle = Math.atan2(endPoint.y - previous.y, endPoint.x - previous.x) * 180 / Math.PI
      marker.setAttribute("d", "M0,0L-8,-3.36L-8,3.36Z")
      marker.setAttribute("transform", `translate(${xy(endPoint)}) rotate(${coord(angle)})`)
      points[points.length - 1] = toward(endPoint, previous, 7)
    }
    path.setAttribute("d", routedPath(points))
    const label = labelElements.get(id)
    if (label) {
      const original = bounds(label.querySelector(":scope > rect"))
      const position = placed?.labels?.[0]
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
