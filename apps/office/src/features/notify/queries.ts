import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import type { InboxCard, NotificationsData, PushState } from "./types";

/** The inbox and who gets its pushes, for /settings/notifications. */
export async function getNotifications(): Promise<NotificationsData> {
  const { email } = await requireSession("/settings/notifications");
  const [push, inbox] = await Promise.all([agentsApi<PushState>("/api/push", email), agentsApi<InboxCard[]>("/api/inbox", email)]);
  return { push, inbox };
}
