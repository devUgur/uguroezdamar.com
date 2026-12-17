"use client";

import { useEffect, useState } from "react";

const ZONE = "Europe/Berlin";

/**
 * The current time in Dortmund. The server cannot know the reader's moment, so it renders a placeholder
 * and the clock appears after hydration; it then updates every 20 seconds.
 */
export function LocalTime({ locale }: { locale: "en" | "de" }) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(timer);
  }, []);

  const parts = now
    ? new Intl.DateTimeFormat(locale === "de" ? "de-DE" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: ZONE, timeZoneName: "short" }).formatToParts(now)
    : [];
  const clock = parts.filter((part) => part.type !== "timeZoneName").map((part) => part.value).join("").trim();
  const zone = parts.find((part) => part.type === "timeZoneName")?.value;
  return (
    <span>
      <time dateTime={now?.toISOString()} className="tabular-nums">{now ? clock : "--:--"}</time>
      {zone ? <span className="ml-2 text-muted-foreground">{zone}</span> : null}
    </span>
  );
}
