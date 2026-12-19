"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import type { ActionState } from "@/src/lib/action";

const PAGE = "/settings/notifications";

/** Stores this browser's PushSubscription (its JSON) at the API, named after the device. */
export async function savePushSubscription(subscription: unknown, label: string): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const input = typeof subscription === "object" && subscription ? subscription : {};
    await agentsApi(`/api/push/subscriptions`, actor, { method: "POST", body: { ...input, label: label.slice(0, 80) } });
    revalidatePath(PAGE);
    return "Dieser Browser bekommt jetzt Benachrichtigungen.";
  });
}

export async function removePushSubscription(endpoint: string): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    await agentsApi(`/api/push/subscriptions`, actor, { method: "DELETE", body: { endpoint } });
    revalidatePath(PAGE);
    return "Dieser Browser bekommt keine Benachrichtigungen mehr.";
  });
}

export async function sendTestPush(): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const { sent } = await agentsApi<{ sent: number }>(`/api/push/test`, actor, { method: "POST" });
    return sent ? `Testnachricht an ${sent} Browser geschickt.` : "Kein Browser hat die Nachricht angenommen.";
  });
}
