"use client";

import { useEffect } from "react";
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@ugur/ui";

/** A page that failed says so and offers the way back, instead of leaving a blank screen on the phone. */
export default function OfficeError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <Empty className="min-h-dvh">
      <EmptyHeader>
        <EmptyTitle>Diese Seite ließ sich nicht laden</EmptyTitle>
        <EmptyDescription>Meist war die Agenten-API kurz nicht erreichbar. Deine Gespräche und Tickets sind davon nicht berührt.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button type="button" onClick={reset}>
          Erneut laden
        </Button>
        {error.digest ? <p className="text-xs text-muted-foreground">Kennung für das Protokoll: {error.digest}</p> : null}
      </EmptyContent>
    </Empty>
  );
}
