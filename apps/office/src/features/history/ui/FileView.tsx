import Image from "next/image";
import { ExternalLinkIcon } from "lucide-react";
import { sizeOf } from "../tree";
import type { CodeBlob } from "../types";

/** Lines above this are not drawn; the rest is on GitHub. */
const LINE_LIMIT = 5_000;

/** One file: its text with line numbers (each line has an anchor, #L12), an image, or why it is not shown. */
export function FileView({ blob, title }: { blob: CodeBlob; title?: string }) {
  const lines = blob.text?.split("\n") ?? [];
  if (lines.at(-1) === "") lines.pop();
  const shown = lines.slice(0, LINE_LIMIT);
  return (
    <section aria-label={title ?? blob.path} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border/60 bg-card/60">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 px-3 py-2 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate font-mono text-foreground">{title ?? blob.path}</span>
        {blob.text !== null ? <span>{lines.length} Zeilen</span> : null}
        <span>{sizeOf(blob.size)}</span>
        {blob.url ? (
          <a href={blob.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:text-foreground">
            GitHub
            <ExternalLinkIcon aria-hidden className="size-3" />
          </a>
        ) : null}
      </header>
      {blob.image ? (
        <div className="relative h-80 w-full bg-background">
          <Image src={blob.image} alt={blob.path} fill unoptimized className="object-contain p-4" />
        </div>
      ) : blob.text === null ? (
        <p className="px-3 py-6 text-sm text-muted-foreground">{blob.note ?? "Kein Inhalt."}</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto bg-background font-mono text-xs [scrollbar-width:thin]">
          <table className="w-full border-collapse">
            <tbody>
              {shown.map((line, index) => (
                <tr key={index} id={`L${index + 1}`} className="target:bg-muted">
                  <td className="w-12 px-2 text-right align-top text-muted-foreground select-none">
                    <a href={`#L${index + 1}`} className="hover:text-foreground">
                      {index + 1}
                    </a>
                  </td>
                  <td className="pr-4 whitespace-pre">{line}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {lines.length > shown.length ? <p className="px-3 py-2 text-muted-foreground">… {lines.length - shown.length} weitere Zeilen auf GitHub.</p> : null}
        </div>
      )}
    </section>
  );
}
