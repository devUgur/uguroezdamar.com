import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { Page } from "@/src/ui/parts";
import type { Overview } from "../queries";
import { SETTINGS } from "../sections";

const number = new Intl.NumberFormat("de-DE");
const usd = (value: number) => `${value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const UNKNOWN = "nicht lesbar";

/** What each section currently says, in one line. */
function lines({ models, projects, team, seats, usage, data }: Overview): Record<string, string> {
  return {
    "/settings/appearance": "Farben, 3D oder Karte, Beschriftung, Abmelden",
    "/settings/projects": projects === null ? UNKNOWN : `${projects} ${projects === 1 ? "Projekt" : "Projekte"}`,
    "/settings/organization": team === null ? UNKNOWN : `${team} aktive Mitarbeiter`,
    "/settings/autonomy": "Was ohne dich laufen darf",
    "/settings/models": models ? `${models.active} von ${models.total} Anbietern aktiv` : UNKNOWN,
    "/settings/usage": usage ? `Heute ${usd(usage.spentUsd)} von ${usd(usage.dailyUsd)}, ${usage.running} von ${usage.parallel} Tickets laufen; Budgets, Cloudflare-Grenzen, Läufe` : UNKNOWN,
    "/settings/machines": seats ? `${seats.online} von ${seats.total} Arbeitsplätzen online` : UNKNOWN,
    "/settings/data": data ? `${data.database} · ${number.format(data.rows)} Zeilen` : UNKNOWN,
  };
}

/** /settings: every section with what it currently says. */
export function OverviewPage({ overview }: { overview: Overview }) {
  const text = lines(overview);
  const sections = SETTINGS.flatMap((group) => group.sections).filter((section) => section.path !== "/settings");
  return (
    <Page title="Übersicht" intro="Alles, was die Arbeit mit den Agenten bestimmt. Änderungen gelten sofort, für Office und Portal.">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {sections.map(({ path, label, icon: Icon }) => (
          <li key={path}>
            <Link href={path} className="flex h-full items-start gap-3 rounded-lg border border-border/60 bg-card/60 p-4 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium">{label}</span>
                <span className="text-xs text-muted-foreground">{text[path]}</span>
              </span>
              <ChevronRightIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}
