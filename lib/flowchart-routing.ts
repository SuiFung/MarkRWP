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

export function distributeFlowchartPorts(routes: Map<string, FlowchartRoute>, nodes: Map<string, RouteBox>, includeExisting = false): Map<string, RoutePorts> {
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
      if (!includeExisting && close(position, point[across])) return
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

export function compressFlowchartPoints(points: ElkPoint[]): ElkPoint[] {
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
        const shortcut = compressFlowchartPoints([...points.slice(0, i + 1), corner, ...points.slice(j)])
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
    const points = compressFlowchartPoints(route.points)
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

export function reconnectFlowchartRoutes(
  original: Map<string, FlowchartRoute>,
  rectangles: Map<string, RouteBox>,
  obstacles: Map<string, RouteBox>,
  canvas: RouteBox,
): Map<string, FlowchartRoute> | undefined {
  const slots = distributeFlowchartPorts(original, rectangles, true)
  const alternatives = new Map<string, ElkPoint[][]>()
  const routes = new Map(original)
  for (const [id, ports] of slots) {
    const route = original.get(id)!
    const { points } = route
    const first = points[0], final = points.at(-1)!
    if ((!ports.start || (close(ports.start.x, first.x) && close(ports.start.y, first.y))) &&
      (!ports.end || (close(ports.end.x, final.x) && close(ports.end.y, final.y)))) continue
    const leading = segment(first, points[1])!
    const trailing = segment(points.at(-2)!, final)!
    const start = ports.start ?? first, end = ports.end ?? final
    const across = otherAxis(leading.axis)
    const candidates: ElkPoint[][] = []
    if (points.length > 2) {
      // Move the existing first and last tracks to the new ports, keeping the bends between them.
      const shifted = points.map((point) => ({ ...point }))
      shifted[0] = start
      shifted[1][across] = start[across]
      shifted[shifted.length - 2][otherAxis(trailing.axis)] = end[otherAxis(trailing.axis)]
      shifted[shifted.length - 1] = end
      candidates.push(compressFlowchartPoints(shifted))
    }
    if (leading.axis === trailing.axis) {
      // An unshared rectangular port can slide to keep an otherwise straight connection.
      const freelyAlign = (box: RouteBox | undefined, lane: number) =>
        box && lane >= box[across] + EDGE_CLEARANCE && lane <= box[across] + sizeOn(box, across) - EDGE_CLEARANCE
      if (close(start[across], end[across])) candidates.push([start, end])
      if (!ports.start && freelyAlign(rectangles.get(route.source), end[across])) {
        candidates.push([{ ...start, [across]: end[across] }, end])
      }
      if (!ports.end && freelyAlign(rectangles.get(route.target), start[across])) {
        candidates.push([start, { ...end, [across]: start[across] }])
      }
      if (Math.abs(start[leading.axis] - end[leading.axis]) >= 20 && !close(start[across], end[across])) {
        const along = leading.axis
        const low = Math.min(start[along], end[along]) + 10, high = Math.max(start[along], end[along]) - 10
        const midpoint = (start[along] + end[along]) / 2
        const nearObstacles = [...obstacles.values()]
          .filter((box) => box[across] < Math.max(start[across], end[across]) &&
            box[across] + sizeOn(box, across) > Math.min(start[across], end[across]))
          .flatMap((box) => [box[along] - 8, box[along] + sizeOn(box, along) + 8])
          .filter((position) => position > low && position < high)
          .sort((a, b) => Math.abs(a - midpoint) - Math.abs(b - midpoint))
          .slice(0, 8)
        const besideLabel = route.label ? [route.label[along] - 12, route.label[along] + sizeOn(route.label, along) + 12]
          .filter((position) => position > low && position < high) : []
        for (const between of new Set([midpoint, low, high, ...nearObstacles, ...besideLabel])) {
          candidates.push([start, { ...start, [leading.axis]: between }, { ...end, [leading.axis]: between }, end])
        }
      }
    }
    if (!candidates.length) return
    alternatives.set(id, candidates)
    // Reserve the new ports on every edge before scoring conflicts with neighbours.
    const preferred = candidates.reduce((best, candidate) => candidate.length < best.length ? candidate : best)
    routes.set(id, { ...route, points: preferred })
  }
  const nodeBoxes = [...obstacles]
  for (const [id, candidates] of alternatives) {
    const route = original.get(id)!
    const { points } = route
    const first = points[0], final = points.at(-1)!
    const others = [...routes].filter(([otherId]) => otherId !== id).map(([, other]) => other)
    const occupied = others.flatMap((other) => segments(other.points))
    let best: FlowchartRoute | undefined
    let bestScore = Infinity
    for (const candidate of candidates) {
      if (candidate.length < 2 || !follows(first, points[1], candidate[0], candidate[1]) ||
        !follows(points.at(-2)!, final, candidate.at(-2)!, candidate.at(-1)!)) continue
      const path = segments(candidate)
      if (path.length !== candidate.length - 1) continue
      if (path.some((line, i) => nodeBoxes.some(([node, box]) =>
        !(i === 0 && node === route.source) && !(i === path.length - 1 && node === route.target) && hitsBox(line, box)))) continue
      if (others.some((other) => other.label && path.some((line) => hitsBox(line, other.label!)))) continue
      const cost = congestion(path, occupied)
      const label = route.label && anchorLabel(route.label, path, (box) =>
        box.x >= 0 && box.y >= 0 && box.x + box.width <= canvas.width && box.y + box.height <= canvas.height &&
        !nodeBoxes.some(([, node]) => boxesOverlap(box, node)) &&
        !others.some((other) => other.label && boxesOverlap(box, other.label)) && !occupied.some((line) => hitsBox(line, box)))
      if (route.label && !label) continue
      const labelMove = route.label && label ? Math.hypot(label.x - route.label.x, label.y - route.label.y) : 0
      // Give a new bend some room away from a node when the route has a clear longer approach.
      const shortApproach = candidate.length > 2 && points.length === 2
        ? Math.max(0, 24 - Math.min(path[0].high - path[0].low, path.at(-1)!.high - path.at(-1)!.low)) : 0
      const score = cost * 1000 + candidate.length * 100 + Math.min(80, labelMove + shortApproach * 4)
      if (score >= bestScore) continue
      best = { ...route, points: candidate, label }
      bestScore = score
    }
    if (!best) return
    routes.set(id, best)
  }
  const congestionCost = (layout: Map<string, FlowchartRoute>) => {
    const paths = [...layout.values()].map(({ points }) => segments(points))
    return paths.reduce((cost, path, index) => cost + congestion(path, paths.slice(0, index).flat()), 0)
  }
  if (congestionCost(routes) > congestionCost(original)) return
  return routes
}
