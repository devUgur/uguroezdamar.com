/** The address of a conversation: it opens in the office's menu of chats. */
export function chatHref(threadId: string, projectId?: string | null): string {
  return `/?${projectId ? `project=${encodeURIComponent(projectId)}&` : ""}view=chats&thread=${encodeURIComponent(threadId)}`;
}

/** Where somebody was before the settings opened, so closing them leads back there. Lives as long as the page does. */
let place = "/";
const closers = new Set<() => void>();

export function rememberPlace(next: string): void {
  place = next;
}

export function lastPlace(): string {
  return place;
}

/** Closes the settings the way their own button does; where that leads is the remembered place. */
export function closeSettings(): void {
  for (const close of closers) close();
}

export function onCloseSettings(close: () => void): () => void {
  closers.add(close);
  return () => {
    closers.delete(close);
  };
}
