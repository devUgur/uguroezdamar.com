"use client";

import { useEffect, useState, useTransition } from "react";
import { Button, toast } from "@ugur/ui";
import type { ActionState } from "@/src/lib/action";
import { removePushSubscription, savePushSubscription, sendTestPush } from "../actions";

type Status = "checking" | "unsupported" | "denied" | "off" | "on";

const STATUS_TEXT: Record<Status, string> = {
  checking: "Prüfe diesen Browser …",
  unsupported: "Dieser Browser kann keine Benachrichtigungen empfangen. Auf dem iPhone geht es erst, wenn das Office über „Zum Home-Bildschirm“ installiert ist.",
  denied: "Benachrichtigungen sind für diese Seite blockiert. Erlaube sie in den Einstellungen des Browsers, dann lade die Seite neu.",
  off: "Dieser Browser bekommt keine Benachrichtigungen.",
  on: "Dieser Browser bekommt eine Benachrichtigung, sobald etwas auf dich wartet, und morgens den Tagesbericht.",
};

function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function deviceLabel(): string {
  const agent = navigator.userAgent;
  const system = /iPhone|iPad/.test(agent) ? "iPhone/iPad" : /Android/.test(agent) ? "Android" : /Mac/.test(agent) ? "Mac" : /Windows/.test(agent) ? "Windows" : "Browser";
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "";
  return [browser, system].filter(Boolean).join(" auf ");
}

function report(state: ActionState) {
  if (state.ok) toast.success(state.message);
  else toast.error(state.message);
}

/** Switches Web Push on or off for this browser; the service worker is /sw.js. */
export function PushToggle({ publicKey }: { publicKey: string | null }) {
  const [status, setStatus] = useState<Status>("checking");
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setStatus("unsupported");
    if (Notification.permission === "denied") return setStatus("denied");
    void navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => setStatus(subscription ? "on" : "off"))
      .catch(() => setStatus("unsupported"));
  }, []);

  const switchOn = () =>
    start(async () => {
      if (!publicKey) return void toast.error("Die Agenten-API hat noch keinen Schlüssel für Benachrichtigungen.");
      if ((await Notification.requestPermission()) !== "granted") return setStatus("denied");
      const registration = await navigator.serviceWorker.ready;
      const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) }));
      const state = await savePushSubscription(subscription.toJSON(), deviceLabel());
      report(state);
      if (state.ok) setStatus("on");
    });

  const switchOff = () =>
    start(async () => {
      const subscription = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (subscription) {
        report(await removePushSubscription(subscription.endpoint));
        await subscription.unsubscribe();
      }
      setStatus("off");
    });

  const test = () => start(async () => report(await sendTestPush()));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {STATUS_TEXT[status]}
      </p>
      <div className="flex flex-wrap gap-2">
        {status === "off" ? (
          <Button size="sm" onClick={switchOn} disabled={pending || !publicKey}>
            Benachrichtigungen einschalten
          </Button>
        ) : null}
        {status === "on" ? (
          <>
            <Button size="sm" variant="outline" onClick={test} disabled={pending}>
              Testnachricht schicken
            </Button>
            <Button size="sm" variant="ghost" onClick={switchOff} disabled={pending}>
              Ausschalten
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
