import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js"

const elk = new ELK()

export function layoutFlowchart(graph: ElkNode): Promise<ElkNode> {
  // ELK's bundled worker can write positions and bend points into its input.
  return elk.layout(structuredClone(graph))
}
