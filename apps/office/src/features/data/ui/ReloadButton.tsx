"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";
import { Button, Spinner } from "@ugur/ui";

/** Loads the page's data again: one request per click, no polling. */
export function ReloadButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? <Spinner /> : <RefreshCwIcon />}
      Neu laden
    </Button>
  );
}
