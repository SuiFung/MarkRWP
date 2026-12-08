import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js"

const elk = new ELK()

export function layoutFlowchart(graph: ElkNode): Promise<ElkNode> {
  return elk.layout(graph)
}
