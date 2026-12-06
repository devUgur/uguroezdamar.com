import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Table } from "@/src/ui/parts";
import { setSearchFeature } from "../actions";
import type { SearchFeatures } from "../types";

type Feature = keyof SearchFeatures;

/** One switch: its state in words and a button that turns it the other way. */
function Toggle({ projectId, feature, on, canManage }: { projectId: string; feature: Feature; on: boolean; canManage: boolean }) {
  return (
    <div className="flex items-center justify-end gap-3">
      <span className={on ? "text-foreground" : "text-muted-foreground"}>{on ? "an" : "aus"}</span>
      {canManage ? (
        <ActionForm action={setSearchFeature} values={{ projectId, feature, on: on ? "0" : "1" }}>
          {/* Context changes how every document is indexed: one more click, because it starts a full run with model calls. */}
          <Submit variant="outline" confirm={feature === "context" ? (on ? "Ausschalten und neu indexieren" : "Einschalten und neu indexieren") : undefined}>
            {on ? "Ausschalten" : "Einschalten"}
          </Submit>
        </ActionForm>
      ) : null}
    </div>
  );
}

/**
 * The switches of the search per project (knowledge plan W2). The reranker orders the hits anew on every search; a
 * measurement shows the numbers with and without it. Context per chunk is written while indexing and needs a full
 * run, so it starts switched off: measure first, then switch it on and measure again.
 */
export function SearchSwitches({ features, projects, canManage }: { features: Record<string, SearchFeatures>; projects: Record<string, string>; canManage: boolean }) {
  const ids = Object.keys(features);
  if (!ids.length) return null;
  return (
    <Table caption="Bausteine der Suche je Projekt" columns={[{ label: "Projekt" }, { label: "Reranker", right: true }, { label: "Kontext je Abschnitt", right: true }]}>
      {ids.map((id) => (
        <tr key={id}>
          <td>{projects[id] ?? id}</td>
          <td>
            <Toggle projectId={id} feature="rerank" on={features[id]!.rerank} canManage={canManage} />
          </td>
          <td>
            <Toggle projectId={id} feature="context" on={features[id]!.context} canManage={canManage} />
          </td>
        </tr>
      ))}
    </Table>
  );
}
