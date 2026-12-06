"use client";

import { useRouter } from "next/navigation";
import { Button } from "@ugur/ui";

/** Loads the page's data again, e.g. to see a machine that just connected. No polling: one request per click. */
export function ReloadButton({ label }: { label: string }) {
  const router = useRouter();
  return (
    <Button type="button" variant="secondary" onClick={() => router.refresh()}>
      {label}
    </Button>
  );
}
