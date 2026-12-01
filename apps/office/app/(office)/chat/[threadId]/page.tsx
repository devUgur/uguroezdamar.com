import { redirect } from "next/navigation";
import { chatHref } from "@/src/lib/place";

/** Links to a conversation from the portal and from before: it opens in the office. */
export default async function ChatThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  redirect(chatHref((await params).threadId));
}
