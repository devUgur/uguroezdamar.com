"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PauseIcon, PlayIcon } from "lucide-react";
import { Button } from "@ugur/ui";

const EVERY_MS = 15_000;

/** Loads the page's data again every 15 seconds while the tab is visible; the button pauses it. */
export function LiveRefresh() {
  const router = useRouter();
  const [live, setLive] = useState(true);
  const [, start] = useTransition();
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") start(() => router.refresh());
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [live, router]);
  return (
    <Button type="button" variant="outline" size="sm" aria-pressed={live} onClick={() => setLive((value) => !value)}>
      {live ? <PauseIcon /> : <PlayIcon />}
      {live ? "Live, alle 15 s" : "Angehalten"}
    </Button>
  );
}
