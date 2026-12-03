import { cn } from "@ugur/core";
import { parsePatch, type DiffLine } from "../diff";

const TONE: Record<DiffLine["kind"], string> = {
  hunk: "bg-muted text-muted-foreground",
  add: "bg-room-qa/15",
  del: "bg-destructive/10",
  same: "",
  note: "text-muted-foreground italic",
};
const SIGN: Record<DiffLine["kind"], string> = { hunk: "", add: "+", del: "−", same: "", note: "" };

/** One file's patch with line numbers, additions and removals in token colors. */
export function DiffView({ patch }: { patch: string }) {
  const lines = parsePatch(patch);
  return (
    <div className="max-h-96 overflow-auto rounded-md border border-border/60 bg-background font-mono text-xs [scrollbar-width:thin]">
      <table className="w-full border-collapse">
        <tbody>
          {lines.map((line, index) => (
            <tr key={index} className={TONE[line.kind]}>
              <td className="w-10 px-1.5 text-right text-muted-foreground select-none">{line.old ?? ""}</td>
              <td className="w-10 px-1.5 text-right text-muted-foreground select-none">{line.new ?? ""}</td>
              <td className="w-4 text-center text-muted-foreground select-none">{SIGN[line.kind]}</td>
              <td className="pr-3 whitespace-pre">{line.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
