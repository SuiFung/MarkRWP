import type { ElkPoint } from "elkjs/lib/elk.bundled.js"

export type RouteBox = ElkPoint & { width: number; height: number }

export type FlowchartRoute = {
  source: string
  target: string
  points: ElkPoint[]
  label?: RouteBox
}

export type RoutePorts = { start?: ElkPoint; end?: ElkPoint }

type Axis = "x" | "y"
type Segment = { axis: Axis; track: number; low: number; high: number }

const EPSILON = 0.05
const EDGE_CLEARANCE = 4
const close = (a: number, b: number) => Math.abs(a - b) < EPSILON
const otherAxis = (axis: Axis): Axis => axis === "x" ? "y" : "x"
const sizeOn = (box: RouteBox, axis: Axis) => axis === "x" ? box.width : box.height

export function distributeFlowchartPorts(routes: Map<string, FlowchartRoute>, nodes: Map<string, RouteBox>): Map<string, RoutePorts> {
  type Port = { id: string; end: keyof RoutePorts; point: ElkPoint; peer: ElkPoint }
  const sides = new Map<string, Port[]>()
  for (const [id, { source, target, points }] of routes) {
    const ends = [
      { node: source, end: "start", point: points[0], neighbor: points[1], peer: points.at(-1)! },
      { node: target, end: "end", point: points.at(-1)!, neighbor: points.at(-2)!, peer: points[0] },
    ] as const
    for (const { node, end, point, neighbor, peer } of ends) {
      const box = nodes.get(node)
      const lead = segment(point, neighbor)
      if (!box || !lead) continue
      const axis = lead.axis
      const near = close(point[axis], box[axis])
      if (!near && !close(point[axis], box[axis] + sizeOn(box, axis))) continue
      const key = `${node}\0${axis}${near ? "-" : "+"}`
      const side = sides.get(key) ?? []
      side.push({ id, end, point, peer })
      sides.set(key, side)
    }
  }

  const result = new Map<string, RoutePorts>()
  for (const [key, side] of sides) {
    if (side.length < 2) continue
    const separator = key.lastIndexOf("\0")
    const box = nodes.get(key.slice(0, separator))!
    const across: Axis = key[separator + 1] === "x" ? "y" : "x"
    side.sort((a, b) => a.point[across] - b.point[across] || a.peer[across] - b.peer[across])
    const spacing = sizeOn(box, across) / (side.length + 1)
    side.forEach(({ id, end, point }, index) => {
      const position = box[across] + spacing * (index + 1)
      if (close(position, point[across])) return
      const ports = result.get(id) ?? {}
      ports[end] = { ...point, [across]: position }
      result.set(id, ports)
    })
  }
  return result
}

function segment(a: ElkPoint, b: ElkPoint): Segment | undefined {
  if (close(a.x, b.x) && close(a.y, b.y)) return
  const axis = close(a.y, b.y) ? "x" : close(a.x, b.x) ? "y" : undefined
  if (axis) return { axis, track: a[otherAxis(axis)], low: Math.min(a[axis], b[axis]), high: Math.max(a[axis], b[axis]) }
}

function segments(points: ElkPoint[]): Segment[] {
  return points.slice(1).flatMap((point, index) => segment(points[index], point) ?? [])
}

function compress(points: ElkPoint[]): ElkPoint[] {
  const result: ElkPoint[] = []
  for (const point of points) {
    while (result.length >= 2) {
      const last = result.at(-1)!
      const incoming = segment(result.at(-2)!, last)
      const outgoing = segment(last, point)
      if (!incoming || !outgoing || incoming.axis !== outgoing.axis) break
      result.pop()
    }
    const last = result.at(-1)
    if (last && close(last.x, point.x) && close(last.y, point.y)) continue
    result.push(point)
  }
  return result
}

function hitsBox(line: Segment, box: RouteBox, padding = 0): boolean {
  const across = otherAxis(line.axis)
  return line.track > box[across] - padding + EPSILON && line.track < box[across] + sizeOn(box, across) + padding - EPSILON &&
    line.low < box[line.axis] + sizeOn(box, line.axis) + padding - EPSILON && line.high > box[line.axis] - padding + EPSILON
}

function boxesOverlap(a: RouteBox, b: RouteBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

function congestion(path: Segment[], occupied: Segment[]): number {
  let cost = 0
  for (const line of path) for (const other of occupied) {
    if (line.axis === other.axis) {
      if (Math.abs(line.track - other.track) < EDGE_CLEARANCE && Math.min(line.high, other.high) - Math.max(line.low, other.low) > EPSILON) cost += 2
    } else if (line.track > other.low + EPSILON && line.track < other.high - EPSILON &&
      other.track > line.low + EPSILON && other.track < line.high - EPSILON) cost++
  }
  return cost
}

function follows(a: ElkPoint, b: ElkPoint, c: ElkPoint, d: ElkPoint): boolean {
  const original = segment(a, b)
  const candidate = segment(c, d)
  return !!original && !!candidate && original.axis === candidate.axis &&
    Math.sign(b[original.axis] - a[original.axis]) === Math.sign(d[original.axis] - c[original.axis])
}

function straightRoutes(route: FlowchartRoute, source: RouteBox, target: RouteBox): FlowchartRoute[] {
  const { points, label } = route
  const start = points[0], end = points[points.length - 1]
  const leading = segment(start, points[1])
  const trailing = segment(points[points.length - 2], end)
  if (!leading || leading.axis !== trailing?.axis) return []
  const across = otherAxis(leading.axis)
  const low = Math.max(source[across], target[across]) + EDGE_CLEARANCE
  const high = Math.min(source[across] + sizeOn(source, across), target[across] + sizeOn(target, across)) - EDGE_CLEARANCE
  if (high < low) return []
  const preferred = label ? label[across] + sizeOn(label, across) / 2 : (start[across] + end[across]) / 2
  const lanes = new Set([Math.max(low, Math.min(high, preferred)), start[across], end[across], low, high, (low + high) / 2])
  return [...lanes].filter((lane) => lane >= low && lane <= high).map((lane) => ({
    ...route,
    points: [{ ...start, [across]: lane }, { ...end, [across]: lane }],
  }))
}

function shortcuts(route: FlowchartRoute): FlowchartRoute[] {
  const { points } = route
  const alternatives: FlowchartRoute[] = []
  // Try bypassing a run of elbows along either of its two orthogonal sides.
  for (let gap = points.length - 1; gap >= 3; gap--) {
    for (let i = 0; i + gap < points.length; i++) {
      const j = i + gap
      for (const corner of [{ x: points[i].x, y: points[j].y }, { x: points[j].x, y: points[i].y }]) {
        const shortcut = compress([...points.slice(0, i + 1), corner, ...points.slice(j)])
        if (shortcut.length < points.length) alternatives.push({ ...route, points: shortcut })
      }
    }
  }
  return alternatives
}

function anchorLabel(label: RouteBox, path: Segment[], isClear: (box: RouteBox) => boolean): RouteBox | undefined {
  let nearest: RouteBox | undefined
  let shortestMove = Infinity
  for (const line of path) {
    const across = otherAxis(line.axis)
    const halfLength = sizeOn(label, line.axis) / 2
    const low = line.low + halfLength + EDGE_CLEARANCE
    const high = line.high - halfLength - EDGE_CLEARANCE
    if (high < low) continue
    const along = Math.max(low, Math.min(high, label[line.axis] + halfLength))
    const candidate = { ...label, [line.axis]: along - halfLength, [across]: line.track - sizeOn(label, across) / 2 }
    const distance = Math.hypot(candidate.x - label.x, candidate.y - label.y)
    if (distance >= shortestMove || !isClear(candidate)) continue
    nearest = candidate
    shortestMove = distance
  }
  return nearest
}

export function simplifyFlowchartRoutes(routes: Map<string, FlowchartRoute>, nodes: Map<string, RouteBox>, canvas: RouteBox): void {
  const nodeBoxes = [...nodes]
  for (const [id, route] of routes) {
    const source = nodes.get(route.source), target = nodes.get(route.target)
    if (!source || !target) continue
    const points = compress(route.points)
    const original = segments(points)
    if (points.length < 4 || points.length > 14 || original.length !== points.length - 1) continue
    const others = [...routes].filter(([otherId]) => id !== otherId).map(([, edge]) => edge)
    const occupied = others.flatMap((edge) => segments(edge.points))
    const originalCost = congestion(original, occupied)
    const candidates = [...straightRoutes({ ...route, points }, source, target), ...shortcuts({ ...route, points })]
    let best: FlowchartRoute | undefined
    let bestCost = originalCost
    for (const candidate of candidates) {
      const next = candidate.points, last = next.length - 1
      if (best && next.length > best.points.length) continue
      if (!follows(points[0], points[1], next[0], next[1]) ||
        !follows(points.at(-2)!, points.at(-1)!, next[last - 1], next[last])) continue
      const path = segments(next)
      if (path.length !== last || path.some((line) => nodeBoxes.some(([nodeId, box]) =>
        hitsBox(line, box, nodeId === route.source || nodeId === route.target ? 0 : 2)))) continue
      if (others.some((edge) => edge.label && path.some((line) => hitsBox(line, edge.label!, 1)))) continue
      // Move the label onto the new track. Keep the original route if no straight
      // segment has room for the label without covering a neighbor.
      const label = route.label && anchorLabel(route.label, path, (box) =>
        box.x >= 0 && box.y >= 0 && box.x + box.width <= canvas.width && box.y + box.height <= canvas.height &&
        !nodeBoxes.some(([, node]) => boxesOverlap(box, node)) &&
        !others.some((edge) => edge.label && boxesOverlap(box, edge.label)) && !occupied.some((line) => hitsBox(line, box)))
      if (route.label && !label) continue
      const cost = congestion(path, occupied)
      if (cost > originalCost || (best && next.length === best.points.length && cost >= bestCost)) continue
      best = { ...candidate, label }
      bestCost = cost
    }
    if (best) routes.set(id, best)
  }
}
