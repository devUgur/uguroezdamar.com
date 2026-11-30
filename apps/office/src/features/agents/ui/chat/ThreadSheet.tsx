"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ListIcon } from "lucide-react";
import { Button, Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@ugur/ui";
import type { Thread, ThreadProject } from "../../types";
import { ThreadList } from "./ThreadList";

/** The list of chats where there is no room for it beside the conversation. */
export function ThreadSheet({ threads, projects }: { threads: Thread[]; projects: ThreadProject[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // A chosen chat closes the list.
  useEffect(() => setOpen(false), [pathname]);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <ListIcon data-icon="inline-start" />
          Alle Chats
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="gap-0 p-0">
        <SheetTitle className="sr-only">Chats</SheetTitle>
        <SheetDescription className="sr-only">Alle Gespräche, neueste zuerst</SheetDescription>
        <ThreadList threads={threads} projects={projects} />
      </SheetContent>
    </Sheet>
  );
}
