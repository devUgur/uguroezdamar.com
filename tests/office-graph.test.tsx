import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));

import { graphHref } from "../apps/office/src/features/graph/labels";
import { parseGraphQuery } from "../apps/office/src/features/graph/queries";
import type { GraphView } from "../apps/office/src/features/graph/types";
import { GraphPage } from "../apps/office/src/features/graph/ui/GraphPage";

/** The knowledge graph in the office (ADR 0056, G2): types, list and one node with its neighbours, all from the URL. */
const view: GraphView = {
  projectId: "gp",
  projectName: "Graph-Projekt",
  query: { type: "task", node: "task:t1", depth: 1 },
  summary: { nodeTypes: ["project", "task", "commit", "file"], edgeTypes: ["part_of", "committed", "touches"], nodes: { project: 1, task: 2, commit: 1, file: 0 }, edges: { part_of: 2, committed: 1 } },
  nodes: [
    { id: "task:t1", type: "task", label: "Login-Formular", status: "done" },
    { id: "task:t2", type: "task", label: "Passkey", status: "backlog" },
  ],
  selected: {
    node: { id: "task:t1", type: "task", label: "Login-Formular", status: "done" },
    neighbors: [
      { direction: "out", edge: "part_of", node: { id: "project:gp", type: "project", label: "Graph-Projekt" }, evidence: "tasks" },
      { direction: "out", edge: "committed", node: { id: "commit:abc", type: "commit", label: "abc Login" }, evidence: "https://github.com/devUgur/graph/commit/abc" },
      { direction: "in", edge: "depends_on", node: { id: "task:t2", type: "task", label: "Passkey" } },
    ],
  },
  error: null,
};

describe("knowledge graph page", () => {
  it("keeps the whole view in the URL", () => {
    expect(parseGraphQuery({ type: "task", q: "  login ", node: "file:a.ts", depth: "2" })).toEqual({ type: "task", q: "login", node: "file:a.ts", depth: 2 });
    expect(parseGraphQuery({ type: "<script>", depth: "9" })).toEqual({ type: undefined, q: undefined, node: undefined, depth: 1 });
    expect(graphHref("gp", { type: "task", node: "task:t1", depth: 2 })).toBe("/settings/projects/gp/graph?type=task&node=task%3At1&depth=2");
    expect(graphHref("gp", {})).toBe("/settings/projects/gp/graph");
  });

  it("shows types with counts, the list and the relations of the chosen node with evidence", () => {
    const html = renderToStaticMarkup(<GraphPage view={view} />);
    expect(html).toContain("Wissensgraph · Graph-Projekt");
    expect(html).toContain("4 Knoten, 3 Beziehungen");
    // Types without nodes are not offered.
    expect(html).toContain("Tickets");
    expect(html).not.toContain(">Dateien<");
    expect(html).toContain("gehört zu (1)");
    expect(html).toContain("committete (1)");
    expect(html).toContain("wird gebraucht von (1)");
    expect(html).toContain('href="https://github.com/devUgur/graph/commit/abc"');
    // The drawing is for the eyes only; the list carries the same links.
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("asks for a choice when no node is selected", () => {
    const html = renderToStaticMarkup(<GraphPage view={{ ...view, selected: null }} />);
    expect(html).toContain("Wähle links einen Knoten");
  });
});
