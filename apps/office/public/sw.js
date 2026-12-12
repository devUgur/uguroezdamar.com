/*
 * The office's service worker (PL6): shows the inbox's pushes and opens the card that was tapped. A question with a
 * recommendation gets a button that answers it right away, an approval two (grant, refuse), through the office's own
 * route (the session cookie).
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = { title: "Office", body: "Etwas wartet auf dich.", url: "/", tag: "inbox" };
  try {
    if (event.data) message = { ...message, ...event.data.json() };
  } catch {
    // An unreadable message still says that something waits.
  }
  const choices = Array.isArray(message.choices) ? message.choices.slice(0, 2) : [];
  const actions = choices.length
    ? choices.map((choice, index) => ({ action: `choice:${index}`, title: choice.label }))
    : message.answer
      ? [{ action: "answer", title: `Empfehlung: ${message.answer.label}` }]
      : [];
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      tag: message.tag,
      renotify: false,
      data: { url: message.url, answer: message.answer ?? null, choices },
      actions,
    }),
  );
});

async function openOffice(url) {
  const target = new URL(url || "/", self.location.origin).href;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of windows) {
    if (new URL(client.url).origin === self.location.origin && "focus" in client) {
      await client.focus();
      if ("navigate" in client) return client.navigate(target);
      return client;
    }
  }
  return self.clients.openWindow(target);
}

self.addEventListener("notificationclick", (event) => {
  const { url, answer: recommended, choices } = event.notification.data ?? {};
  event.notification.close();
  const picked = event.action.startsWith("choice:") ? (choices ?? [])[Number(event.action.slice(7))] : null;
  const answer = picked ?? (event.action === "answer" ? recommended : null);
  if (answer) {
    event.waitUntil(
      fetch("/inbox/answer", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cardId: answer.cardId, answer: answer.value }),
      })
        .then((response) =>
          response.ok
            ? self.registration.showNotification(picked ? "Entschieden" : "Beantwortet", { body: answer.value, tag: answer.cardId })
            : openOffice(url),
        )
        .catch(() => openOffice(url)),
    );
    return;
  }
  event.waitUntil(openOffice(url));
});
