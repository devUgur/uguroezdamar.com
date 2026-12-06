import { Badge } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { ago, when } from "@/src/lib/time";
import { listBox, Nothing } from "@/src/ui/parts";
import { revokeReadToken } from "../../variable-actions";
import { STAGE_LABELS, type ReadToken } from "../../variable-types";
import { AddReadToken } from "./AddReadToken";

interface ReadTokensProps {
  projectId: string;
  tokens: ReadToken[];
  exportUrl: string | null;
  /** Seconds since the epoch, from the server, so the page says the same on both sides. */
  now: number;
}

/** Read tokens for CI: each reads one stage of this project and nothing else, and each expires. */
export function ReadTokens({ projectId, tokens, exportUrl, now }: ReadTokensProps) {
  return (
    <div className="flex flex-col gap-3">
      {tokens.length ? (
        <ul className={listBox}>
          {tokens.map((token) => {
            const expired = token.expiresAt <= now;
            return (
              <li key={token.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="truncate">{token.name}</span>
                    <Badge variant="outline">{STAGE_LABELS[token.stage]}</Badge>
                    {expired ? <Badge variant="destructive">abgelaufen</Badge> : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {expired ? "Abgelaufen" : "Gültig bis"}{" "}
                    <time dateTime={new Date(token.expiresAt * 1000).toISOString()}>{when(token.expiresAt)}</time> ·{" "}
                    {token.lastUsedAt ? `zuletzt benutzt ${ago(token.lastUsedAt, now * 1000)}` : "noch nie benutzt"}
                  </p>
                </div>
                <ActionForm action={revokeReadToken} values={{ projectId, tokenId: token.id }}>
                  <Submit variant="ghost" confirm="Wirklich widerrufen?">
                    Widerrufen
                  </Submit>
                </ActionForm>
              </li>
            );
          })}
        </ul>
      ) : (
        <Nothing>Noch kein Lese-Token. Ein Deploy-Workflow braucht eins je Stufe, die er ausliefert.</Nothing>
      )}
      <AddReadToken projectId={projectId} exportUrl={exportUrl} />
    </div>
  );
}
