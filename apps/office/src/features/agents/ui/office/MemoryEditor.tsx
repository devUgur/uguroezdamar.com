"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Textarea, toast } from "@ugur/ui";
import { loadMemory, saveMemory } from "../../actions";
import type { AgentMemory } from "../../types";

interface MemoryEditorProps {
  agentId: string;
  projectId: string;
  content: string;
  version: number;
}

const when = (seconds: number) => new Date(seconds * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

/**
 * What an employee remembers about a project: read it, correct it, go back to an earlier version. Saving writes a new
 * version; the agent reads it in its next run. A version the agent wrote meanwhile is never overwritten unseen: the
 * save is refused and the text reloaded.
 */
export function MemoryEditor({ agentId, projectId, content, version }: MemoryEditorProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(content);
  /** What stands there after a save: the profile around this editor is not loaded again by itself. */
  const [shown, setShown] = useState({ content, version });
  const [memory, setMemory] = useState<AgentMemory | null>(null);
  const [busy, start] = useTransition();
  const limit = memory?.limit ?? 4_000;
  const base = memory?.current?.version ?? shown.version;

  function open() {
    setEditing(true);
    start(async () => {
      const loaded = await loadMemory(agentId, projectId);
      if (!loaded) return;
      setMemory(loaded);
      setText(loaded.current?.content ?? "");
    });
  }

  function save() {
    start(async () => {
      const result = await saveMemory(agentId, projectId, text, base);
      if (!result.ok) {
        toast.error(result.error ?? "Speichern fehlgeschlagen.");
        // The agent may have written meanwhile: show what is there now.
        const loaded = await loadMemory(agentId, projectId);
        if (loaded) setMemory(loaded);
        return;
      }
      toast.success(result.message ?? "Gespeichert.");
      setShown({ content: text.trim(), version: base + 1 });
      setMemory(null);
      setEditing(false);
      router.refresh();
    });
  }

  if (!editing) {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <pre className="max-h-48 w-full overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted p-3 font-mono text-[11px] leading-5">{shown.content}</pre>
        <Button type="button" variant="outline" size="sm" onClick={open}>
          Ansehen und korrigieren
        </Button>
      </div>
    );
  }

  const over = text.trim().length > limit;
  return (
    <div className="flex flex-col gap-2">
      <Textarea value={text} onChange={(event) => setText(event.target.value)} rows={10} aria-label="Gedächtnis des Mitarbeiters in diesem Projekt" className="font-mono text-xs" disabled={busy} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" onClick={save} disabled={busy || over || text.trim() === (memory?.current?.content ?? shown.content)}>
          Als neue Fassung speichern
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={busy}>
          Abbrechen
        </Button>
        <span className={over ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {text.trim().length.toLocaleString("de-DE")} von {limit.toLocaleString("de-DE")} Zeichen · Fassung {base}
        </span>
      </div>
      {memory?.versions.length ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground underline-offset-4 hover:underline">Frühere Fassungen ({memory.versions.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {memory.versions.map((entry) => (
              <li key={entry.version} className="flex flex-col gap-1 rounded-md border border-border/60 p-2">
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  Fassung {entry.version} · {when(entry.createdAt)} · {entry.writtenBy === agentId ? "vom Mitarbeiter" : `von ${entry.writtenBy}`}
                  <Button type="button" variant="ghost" size="sm" onClick={() => setText(entry.content)} disabled={busy}>
                    In das Feld laden
                  </Button>
                </span>
                <p className="line-clamp-3 whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground">{entry.content}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
