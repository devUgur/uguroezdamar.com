import { Table } from "@/src/ui/parts";
import { RIGHT_LABEL, type CapabilityInfo, type PluginInfo } from "../../connection-types";

const HOW: Record<CapabilityInfo["use"], (capability: CapabilityInfo) => string> = {
  default: () => "Jede passende Verbindung des Kontos",
  derived: (capability) => `Folgt aus: ${capability.from ?? "einer Einstellung des Projekts"}`,
  choice: () => "Du bindest eine je Projekt",
};

/** What a project can use at all, which plugin offers it today, and whether using it reaches beyond the platform. */
export function CapabilityTable({ capabilities, plugins }: { capabilities: CapabilityInfo[]; plugins: PluginInfo[] }) {
  const label = (id: string) => plugins.find((plugin) => plugin.id === id)?.label ?? id;
  return (
    <Table caption="Fähigkeiten und ihre Plugins" columns={[{ label: "Fähigkeit" }, { label: "Wie ein Projekt dazu kommt" }, { label: "Plugin" }, { label: "Nach außen" }]}>
      {capabilities.map((capability) => (
        <tr key={capability.id}>
          <td>
            <span className="block">{capability.label}</span>
            <span className="block max-w-xs text-xs text-muted-foreground">{capability.text}</span>
          </td>
          <td className="text-muted-foreground">{HOW[capability.use](capability)}</td>
          <td>{capability.plugins.length ? capability.plugins.map(label).join(", ") : <span className="text-muted-foreground">noch keins</span>}</td>
          <td className="text-muted-foreground">{capability.actionClass ? `${RIGHT_LABEL[capability.actionClass] ?? capability.actionClass}, nur mit dir` : "–"}</td>
        </tr>
      ))}
    </Table>
  );
}
