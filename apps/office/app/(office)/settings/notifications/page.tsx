import type { Metadata } from "next";
import { getNotifications, NotificationsPage } from "@/src/features/notify";

export const metadata: Metadata = { title: "Benachrichtigungen" };

export default async function Notifications() {
  return <NotificationsPage data={await getNotifications()} />;
}
