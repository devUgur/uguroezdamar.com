"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Button, toast } from "@ugur/ui";
import { cn } from "@ugur/core";
import { decideApproval } from "../../actions";
import type { Approval } from "../../types";
import { ACTION_LABEL, dangersOf, ruleOf } from "./approval";
import { ApprovalPreviewView } from "./ApprovalPreviewView";

interface ApprovalCardProps {
  approval: Approval;
  /** Called once the decision went through; the card leaves the live view. */
  onDecided: (id: string) => void;
  /** Who asks, for which project and ticket, and when (the inspector); it then names the rule and the time itself. */
  context?: ReactNode;
}

/** How long the owner has, in the words one reads at a glance: "noch 3 Std.", "noch 12 Min.", "abgelaufen". */
export function timeLeft(expiresAt: number, now = Date.now() / 1000): string {
  const minutes = Math.floor((expiresAt - now) / 60);
  if (minutes < 1) return "abgelaufen";
  if (minutes < 60) return `noch ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `noch ${hours} Std.` : `noch ${Math.floor(hours / 24)} Tage`;
}

/**
 * An action with outside effect that waits for the owner. Security-relevant ones are marked red.
 * Built for one hand on a phone: the time left stands in the first line, and the two answers lie side by side over
 * the full width at the lower edge, where they stay in sight while a long preview scrolls.
 */
export function ApprovalCard({ approval, onDecided, context }: ApprovalCardProps) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<string | null>(null);
  const security = approval.risk === "security";
  const dangers = dangersOf(approval);
  const rule = context ? null : ruleOf(approval);

  function decide(decision: "approve" | "reject") {
    startTransition(async () => {
      const outcome = await decideApproval(approval.id, decision);
      if (!outcome.ok) {
        toast.error(outcome.error ?? outcome.message ?? "Aktion fehlgeschlagen.");
        setResult(outcome.error ?? "Fehlgeschlagen");
        return;
      }
      setResult(decision === "approve" ? "Freigegeben und ausgeführt." : "Abgelehnt.");
      onDecided(approval.id);
    });
  }

  return (
    <section
      aria-label="Freigabe"
      className={cn("flex flex-col gap-3 rounded-lg border bg-card p-4 text-sm", security ? "border-destructive" : "border-primary/40")}
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-semibold">Freigabe nötig: {ACTION_LABEL[approval.action] ?? approval.action}</p>
          {approval.expiresAt ? (
            <span suppressHydrationWarning className="shrink-0 text-xs text-muted-foreground" title={`Läuft ab: ${new Date(approval.expiresAt * 1000).toLocaleString("de-DE")}`}>
              {timeLeft(approval.expiresAt)}
            </span>
          ) : null}
        </div>
        <p className="break-words text-muted-foreground">{approval.summary ?? approval.action}</p>
      </div>
      {context}
      <ApprovalPreviewView preview={approval.preview} />
      {dangers.length ? (
        <ul className="flex flex-col gap-1 text-destructive">
          {dangers.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}
      {rule ? <p className="text-xs text-muted-foreground">Warum: {rule}</p> : null}
      {result ? (
        <p className="text-xs text-muted-foreground">{result}</p>
      ) : (
        <div className="sticky bottom-0 -mx-4 -mb-4 flex gap-2 rounded-b-lg border-t border-border bg-card p-3">
          <Button type="button" className="flex-1 pointer-coarse:h-11" disabled={pending} onClick={() => decide("approve")}>
            Freigeben
          </Button>
          <Button type="button" variant="secondary" className="flex-1 pointer-coarse:h-11" disabled={pending} onClick={() => decide("reject")}>
            Ablehnen
          </Button>
        </div>
      )}
    </section>
  );
}
