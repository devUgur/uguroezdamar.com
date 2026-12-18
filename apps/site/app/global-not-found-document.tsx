"use client";

import { usePathname } from "next/navigation";
import { NotFoundMoment } from "@/src/components/public/NotFoundMoment";

export default function GlobalNotFoundDocument({ fontClassName }: { fontClassName: string }) {
  const german = usePathname()?.startsWith("/de/") ?? false;
  return (
    <html lang={german ? "de" : "en"} className={fontClassName}>
      <body className="min-h-dvh bg-background text-foreground antialiased">
        <main className="flex min-h-dvh flex-col justify-center">
          <NotFoundMoment locale={german ? "de" : "en"} />
        </main>
      </body>
    </html>
  );
}
