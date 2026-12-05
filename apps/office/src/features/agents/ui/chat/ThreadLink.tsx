"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { chatHref } from "@/src/lib/place";
import { changeAddress } from "../office/address";

/** Opens a conversation in the office's own menu, without a request for a page. */
export function openThread(threadId: string): void {
  changeAddress((query) => {
    query.set("view", "chats");
    query.set("thread", threadId);
  }, { leave: true });
}

/** A link to a conversation: it opens at once, and closes the settings if they are open. */
export function ThreadLink({ threadId, ...props }: { threadId: string } & Omit<ComponentProps<typeof Link>, "href">) {
  return (
    <Link
      {...props}
      href={chatHref(threadId)}
      prefetch={false}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openThread(threadId);
      }}
    />
  );
}
