import { expect, it } from "vitest"

import { reconnectFlowchartRoutes, type FlowchartRoute, type RouteBox } from "./flowchart-routing"

it("slides unshared ports to keep mixed incoming and outgoing connections straight", () => {
  const nodes = new Map<string, RouteBox>([
    ["shared", { x: 50, y: 90, width: 100, height: 30 }],
    ["left", { x: 40, y: 10, width: 45, height: 30 }],
    ["center", { x: 80, y: 10, width: 50, height: 30 }],
    ["right", { x: 115, y: 10, width: 45, height: 30 }],
  ])
  const routes = new Map<string, FlowchartRoute>([
    ["out-left", { source: "shared", target: "left", points: [{ x: 60, y: 90 }, { x: 60, y: 40 }] }],
    ["incoming", { source: "center", target: "shared", points: [{ x: 110, y: 40 }, { x: 110, y: 90 }] }],
    ["out-right", { source: "shared", target: "right", points: [{ x: 140, y: 90 }, { x: 140, y: 40 }] }],
  ])
  const updated = reconnectFlowchartRoutes(routes, nodes, nodes, { x: 0, y: 0, width: 200, height: 140 })
  expect([...updated!.values()].map(({ points }) => points.map(({ x }) => x))).toEqual([
    [75, 75], [100, 100], [125, 125],
  ])
})
