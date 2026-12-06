import type { ApprovalPreview } from "../../types";

/** What an approval would change: the files of a commit with the start of their content, or a pull request. */
export function ApprovalPreviewView({ preview }: { preview: ApprovalPreview | undefined }) {
  if (!preview) return null;
  if (preview.kind === "pull_request") {
    return (
      <div className="flex flex-col gap-1 rounded-md border border-border bg-muted/40 p-3 text-xs">
        <p>
          <span className="text-muted-foreground">Pull Request von </span>
          <code className="font-mono">{preview.branch ?? "?"}</code>
        </p>
        {preview.title ? <p className="font-medium">{preview.title}</p> : null}
        {preview.body ? <p className="line-clamp-6 whitespace-pre-line text-muted-foreground">{preview.body}</p> : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-xs">
      <p className="text-muted-foreground">
        {preview.files.length} {preview.files.length === 1 ? "Datei" : "Dateien"} auf <code className="font-mono text-foreground">{preview.branch ?? "?"}</code>
        {preview.message ? <> · {preview.message}</> : null}
      </p>
      <ul className="flex flex-col gap-1.5">
        {preview.files.map((file) => (
          <li key={file.path}>
            <details className="rounded-md border border-border bg-muted/40">
              <summary className="cursor-pointer px-3 py-1.5 font-mono">
                {file.delete ? "löschen: " : ""}
                {file.path}
                {file.delete ? null : <span className="text-muted-foreground"> · {file.lines} Zeilen</span>}
              </summary>
              {file.delete ? null : (
                <pre className="max-h-64 overflow-auto border-t border-border px-3 py-2 font-mono text-xs leading-relaxed">{file.excerpt}</pre>
              )}
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
