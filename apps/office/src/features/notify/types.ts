/** What waits on Ugur, as the API builds it (apps/api/src/notify/inbox.ts). */
export interface InboxCard {
  id: string;
  kind: "question" | "approval" | "acceptance" | "waiting" | "stuck";
  projectId: string | null;
  projectName: string | null;
  subject: string;
  question: string;
  options: string[];
  recommendation: string | null;
  consequence: string | null;
  since: number;
  deadline: number | null;
  href: string;
}

export interface PushReceiver {
  id: string;
  label: string | null;
  actor: string;
  createdAt: number;
  lastOkAt: number | null;
  failures: number;
}

export interface PushState {
  /** The VAPID key for the browser; null while the API's key store is not set up. */
  publicKey: string | null;
  subscriptions: PushReceiver[];
}

export interface NotificationsData {
  push: PushState;
  inbox: InboxCard[];
}
