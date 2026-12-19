import { type Locale } from "@/src/features/navigation/copy";

const TEXT = {
  en: {
    section: "Now building",
    heading: "A platform where AI agents build software.",
    body: "Alongside my other work I'm building my own platform for AI agents that automate software development. They work on their own branches and hand every change over as a pull request for review.",
    rows: [
      { term: "Status", value: "In development" },
      { term: "Runtime", value: "Cloudflare Workers · Node.js" },
      { term: "Data", value: "D1 · PostgreSQL" },
    ],
    flow: ["ticket", "branch", "code", "test", "pull request"],
  },
  de: {
    section: "Gerade in Arbeit",
    heading: "Eine Plattform, auf der KI-Agenten Software bauen.",
    body: "Neben meiner übrigen Arbeit baue ich eine eigene Plattform für KI-Agenten, die Softwareentwicklung automatisieren. Sie arbeiten auf eigenen Branches und übergeben jede Änderung als Pull Request zur Prüfung.",
    rows: [
      { term: "Status", value: "In Entwicklung" },
      { term: "Laufzeit", value: "Cloudflare Workers · Node.js" },
      { term: "Daten", value: "D1 · PostgreSQL" },
    ],
    flow: ["ticket", "branch", "code", "test", "pull request"],
  },
} as const;

/**
 * The project in progress, kept small: a sentence, a spec sheet and the way a change moves through
 * the agents' workflow, stepping like the delivery pipeline in the cross-section. No link: the
 * platform is not public.
 */
export function NowBuilding({ number, locale = "en" }: { number: string; locale?: Locale }) {
  const text = TEXT[locale];
  return (
    <section aria-labelledby="now-heading" className="site-section">
      <div className="site-container grid gap-12 md:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] md:gap-16">
        <div>
          <p className="mb-6 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground md:text-sm">
            {number} <span className="mx-2 text-border">/</span> {text.section}
          </p>
          <h2 id="now-heading" className="max-w-2xl text-[clamp(2rem,4.5vw,3.75rem)] leading-[1.05] tracking-tight">{text.heading}</h2>
          <p className="mt-6 max-w-xl text-base leading-7 text-muted-foreground md:text-lg md:leading-8">{text.body}</p>
        </div>

        <div className="self-end border border-border">
          <dl className="font-mono text-xs uppercase tracking-[0.1em]">
            {text.rows.map((row, index) => (
              <div key={row.term} className="flex items-baseline justify-between gap-6 border-b border-border px-5 py-4">
                <dt className="text-muted-foreground">{row.term}</dt>
                <dd className={index === 0 ? "xs-live" : "text-right text-foreground"}>{row.value}</dd>
              </div>
            ))}
          </dl>
          <ol className="xs-pipeline p-5 font-mono">
            {text.flow.map((step) => <li key={step} className="xs-step">{step}</li>)}
          </ol>
        </div>
      </div>
    </section>
  );
}
