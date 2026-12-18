import { type Locale } from "@/src/features/navigation/copy";

const PILLARS = {
  en: [
    {
      label: "Interface engineering",
      summary:
        "Accessible, responsive interfaces and coherent application flows — from Vue, Nuxt and Angular to React, Next.js and TypeScript.",
      disciplines: ["React / Next.js", "Vue / Nuxt", "Angular", "TypeScript"],
    },
    {
      label: "APIs & data",
      summary:
        "The systems behind the UI: Node.js, Laravel and Python services, REST APIs, authentication and practical data modeling.",
      disciplines: ["Node.js / Python", "Laravel / PHP", "REST APIs", "PostgreSQL"],
    },
    {
      label: "Infrastructure & delivery",
      summary:
        "Development environments and release workflows with Linux, CI pipelines, GitHub Actions, Docker and cloud infrastructure.",
      disciplines: ["Linux", "CI / CD", "Cloudflare"],
    },
  ],
  de: [
    {
      label: "Oberflächen",
      summary:
        "Barrierearme, responsive Oberflächen und schlüssige Abläufe in der Anwendung – von Vue, Nuxt und Angular bis React, Next.js und TypeScript.",
      disciplines: ["React / Next.js", "Vue / Nuxt", "Angular", "TypeScript"],
    },
    {
      label: "APIs & Daten",
      summary:
        "Die Systeme hinter der Oberfläche: Services in Node.js, Laravel und Python, REST-APIs, Authentifizierung und praxisnahe Datenmodelle.",
      disciplines: ["Node.js / Python", "Laravel / PHP", "REST APIs", "PostgreSQL"],
    },
    {
      label: "Infrastruktur & Auslieferung",
      summary:
        "Entwicklungsumgebungen und Release-Abläufe mit Linux, CI-Pipelines, GitHub Actions, Docker und Cloud-Infrastruktur.",
      disciplines: ["Linux", "CI / CD", "Cloudflare"],
    },
  ],
} as const;

const TEXT = {
  en: {
    eyebrow: "Engineering scope",
    title: "From interface to infrastructure.",
    lede: "I work across the layers of a product — how it feels, how data flows, and how it is shipped and maintained.",
    technologies: "Key technologies",
  },
  de: {
    eyebrow: "Arbeitsbereiche",
    title: "Von der Oberfläche bis zur Infrastruktur.",
    lede: "Ich arbeite über alle Schichten eines Produkts – wie es sich anfühlt, wie Daten fließen und wie es ausgeliefert und betrieben wird.",
    technologies: "Wichtige Technologien",
  },
} as const;

/** Editorial, static proof of engineering breadth; no client-side JavaScript. */
export function Capabilities({ number, locale = "en" }: { number?: string; locale?: Locale }) {
  const text = TEXT[locale];
  return (
    <section id="capabilities" aria-labelledby="capabilities-heading" className="site-section bg-foreground text-background">
      <div className="site-container">
        <div className="reveal grid gap-7 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-4">
            <p className="font-mono text-xs uppercase tracking-[0.16em] text-background/70">
              {number ? <>{number} <span className="mx-2 text-background/30">/</span> </> : null}{text.eyebrow}
            </p>
          </div>
          <div className="md:col-span-8">
            <h2 id="capabilities-heading" className="max-w-3xl font-serif text-4xl leading-[1.12] tracking-tight sm:text-5xl lg:text-6xl">
              {text.title}
            </h2>
            <p className="mt-6 max-w-2xl text-base leading-7 text-background/75 md:text-lg md:leading-8">
              {text.lede}
            </p>
          </div>
        </div>

        <ol className="capabilities-list mt-14 grid border-t border-background/25 md:mt-20 md:grid-cols-3">
          {PILLARS[locale].map((pillar, index) => (
            <li
              key={pillar.label}
              className="reveal border-b border-background/25 py-8 md:border-b-0 md:py-10 md:pr-8 md:[&:not(:first-child)]:border-l md:[&:not(:first-child)]:pl-8"
            >
              <p className="font-mono text-xs text-background/65">{String(index + 1).padStart(2, "0")}</p>
              <h3 className="mt-5 font-serif text-2xl leading-snug md:text-[1.7rem]">{pillar.label}</h3>
              <p className="mt-4 max-w-sm text-sm leading-7 text-background/75">{pillar.summary}</p>
              <ul aria-label={`${text.technologies}: ${pillar.label}`} className="mt-7 flex flex-wrap gap-2">
                {pillar.disciplines.map((discipline) => (
                  <li key={discipline} className="border border-background/25 px-2 py-1 font-mono text-[11px] text-background/80">
                    {discipline}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
