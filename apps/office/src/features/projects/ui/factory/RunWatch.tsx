"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";

const EVERY_MS = 8_000;

/** Looks again while a run still moves: a deployment that ends it arrives at the API, not at this page. */
export function RunWatch() {
  const router = useRouter();
  const [, start] = useTransition();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") start(() => router.refresh());
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [router]);
  return <p className="text-xs text-muted-foreground">Die Seite schaut alle paar Sekunden nach.</p>;
}
