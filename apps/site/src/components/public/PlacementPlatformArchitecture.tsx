interface PlacementPlatformArchitectureProps {
  locale?: "en" | "de";
}

interface ArchitectureNode {
  title: string;
  runtime: string;
  note: string;
}

interface ArchitectureBand {
  id: string;
  tag: string;
  /** How this band talks to the one below it. */
  link?: string;
  nodes: ArchitectureNode[];
}

function bands(de: boolean): ArchitectureBand[] {
  return [
    {
      id: "clients",
      tag: de ? "ANWENDUNGEN" : "APPLICATIONS",
      link: "REST · JSON Web Token · Socket.IO",
      nodes: [
        {
          title: de ? "Webanwendung" : "Web application",
          runtime: "Vue 3 · Pinia",
          note: de ? "Marken, Gastgeber, Betreiber" : "Brands, hosts, operators",
        },
        {
          title: de ? "Partner-Portal" : "Partner portal",
          runtime: "Vue 3 · Pinia",
          note: de ? "Onboarding, Produktverwaltung" : "Onboarding, product management",
        },
        {
          title: de ? "Admin-Konsole" : "Admin console",
          runtime: "Vue 3 · Pinia",
          note: de ? "Freigaben, Nutzer, Server-Monitoring" : "Approvals, users, server monitoring",
        },
        {
          title: de ? "Gäste-App" : "Guest app",
          runtime: de ? "geplant" : "planned",
          note: de ? "Produktbewertungen, nicht umgesetzt" : "Product ratings, not built",
        },
      ],
    },
    {
      id: "api",
      tag: "API",
      link: de ? "Datenhaltung und externe Dienste" : "Persistence and external services",
      nodes: [
        {
          title: de ? "API-Server" : "API server",
          runtime: "Node.js · Express · TypeScript",
          note: de
            ? "Routen → Middleware → Controller → Services → Modelle"
            : "Routes → middleware → controllers → services → models",
        },
      ],
    },
    {
      id: "services",
      tag: de ? "DATEN & DIENSTE" : "DATA & SERVICES",
      nodes: [
        {
          title: "MongoDB",
          runtime: "Mongoose",
          note: de ? "Nutzer, Wohnungen, Angebote, Lager" : "Users, flats, offers, warehouses",
        },
        {
          title: "Redis",
          runtime: "Rate limiting",
          note: de ? "Adapter für Socket.IO" : "Adapter for Socket.IO",
        },
        {
          title: "DocuSign",
          runtime: "E-signature",
          note: de ? "Eingebettete Unterschrift, Webhook" : "Embedded signing, webhook",
        },
        {
          title: "Lexoffice",
          runtime: de ? "Buchhaltung" : "Accounting",
          note: de ? "Angebote und Rechnungen" : "Quotations and invoices",
        },
        {
          title: de ? "Mailserver" : "Mail server",
          runtime: "SMTP",
          note: de ? "E-Mails aus Vorlagen" : "Templated e-mail",
        },
      ],
    },
  ];
}

const GRID_BY_COUNT: Record<number, string> = {
  1: "grid-cols-1",
  4: "grid-cols-1 sm:grid-cols-2",
  5: "grid-cols-1 sm:grid-cols-2",
};

export function PlacementPlatformArchitecture({ locale = "en" }: PlacementPlatformArchitectureProps) {
  const de = locale === "de";

  return (
    <figure
      role="figure"
      aria-label={de ? "Systemarchitektur der Plattform" : "Platform system architecture"}
      className="my-8 rounded-none border border-border bg-surface/50 p-6 sm:p-8"
    >
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2 border-b border-border/80 pb-4">
        <div>
          <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            {de ? "Systemarchitektur" : "System architecture"}
          </span>
          <h3 className="font-serif text-xl font-medium text-foreground sm:text-2xl">
            {de ? "Vier Anwendungen, eine API" : "Four applications, one API"}
          </h3>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">TypeScript · Vue 3 · Express · MongoDB</span>
      </div>

      <div className="space-y-3">
        {bands(de).map((band) => (
          <div key={band.id} className="space-y-3">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground">
              {band.tag}
            </span>
            <div className={`grid gap-3 ${GRID_BY_COUNT[band.nodes.length] ?? "grid-cols-1"}`}>
              {band.nodes.map((node) => (
                <div key={node.title} className="border border-border bg-background p-4">
                  <span className="rounded-xs border border-border/60 bg-surface px-2 py-0.5 font-mono text-[11px] text-foreground/80">
                    {node.runtime}
                  </span>
                  <h4 className="mt-2 font-serif text-lg font-medium text-foreground">{node.title}</h4>
                  <p className="mt-2 font-mono text-xs text-muted-foreground">{node.note}</p>
                </div>
              ))}
            </div>
            {band.link ? (
              <p className="flex items-center justify-center gap-2 font-mono text-[11px] text-muted-foreground">
                <span aria-hidden="true">↓</span>
                <span>{band.link}</span>
              </p>
            ) : null}
          </div>
        ))}
      </div>

      <figcaption className="mt-6 border-t border-border/60 pt-4 font-mono text-[11px] leading-5 text-muted-foreground">
        {de
          ? "Auslieferung: Jenkins baut jedes Repository je Branch und liefert auf Entwicklungs-, Test- und Produktivumgebung aus, den Server mit PM2, die Frontends mit Docker Compose."
          : "Delivery: Jenkins builds each repository per branch and deploys to development, staging and production, the server with PM2 and the front ends with Docker Compose."}
      </figcaption>
    </figure>
  );
}

export default PlacementPlatformArchitecture;
