import type { Project } from "@/src/content/projects";
import { type Locale } from "@/src/features/navigation/copy";
import { CrossSectionScene, type Layer } from "./CrossSectionScene";

/** Which layer a technology belongs to. Only names that appear in the project's own frontmatter are shown. */
const LAYER_OF: Record<string, Layer> = {
  "Next.js": "interface",
  React: "interface",
  Angular: "interface",
  Vue: "interface",
  Astro: "interface",
  "Tailwind CSS": "interface",
  TypeScript: "components",
  "shadcn/ui": "components",
  Hono: "api",
  Mastra: "api",
  "Node.js": "api",
  Express: "api",
  Laravel: "api",
  PHP: "api",
  "PostgreSQL (Neon)": "data",
  PostgreSQL: "data",
  "Drizzle ORM": "data",
  Prisma: "data",
  MongoDB: "data",
  MySQL: "data",
  Redis: "data",
  "Cloudflare Workers": "delivery",
  Vercel: "delivery",
  Docker: "delivery",
  "GitHub Actions": "delivery",
};

const TEXT = {
  en: {
    eyebrow: "Cross-section",
    heading: "Every product has layers. I work on all of them.",
    captions: [
      { title: "Interface", text: "What people see and touch: the screen, its states, its flow." },
      { title: "Components", text: "The same screen as parts: layout, navigation, cells that repeat." },
      { title: "API & Data", text: "Behind every part, an endpoint and a table. Requests travel down, answers come back up." },
      { title: "Delivery", text: "Built, tested, deployed — and kept running." },
    ],
  },
  de: {
    eyebrow: "Querschnitt",
    heading: "Jedes Produkt hat Schichten. Ich arbeite an allen.",
    captions: [
      { title: "Oberfläche", text: "Was Menschen sehen und anfassen: der Screen, seine Zustände, sein Ablauf." },
      { title: "Komponenten", text: "Derselbe Screen in Teilen: Layout, Navigation, Zellen, die sich wiederholen." },
      { title: "API & Daten", text: "Hinter jedem Teil ein Endpunkt und eine Tabelle. Anfragen laufen nach unten, Antworten zurück." },
      { title: "Auslieferung", text: "Gebaut, getestet, ausgeliefert – und am Laufen gehalten." },
    ],
  },
} as const;

/** The caption of each step names the technologies of its layer; API and data share a step. */
const STEP_LAYERS: Layer[][] = [["interface"], ["components"], ["api", "data"], ["delivery"]];

/**
 * One real product, taken apart while the reader scrolls: its screen tilts, then splits into the four
 * layers it is made of, held together by assembly axes that carry requests through the stack. The
 * stage is pinned on wide screens; on phones and without motion the exploded view stands still.
 */
export function CrossSection({ project, locale = "en" }: { project: Project; locale?: Locale }) {
  if (!project.cover) return null;
  const text = TEXT[locale];
  const stack = (layers: Layer[]) => project.technologies.filter((name) => layers.includes(LAYER_OF[name] as Layer));
  const tags = text.captions.map((caption, index) => `${String(index + 1).padStart(2, "0")} ${caption.title}`);

  return (
    <section className="xs-root xs-stack xs-spec--inset" aria-labelledby="xs-stack-heading" data-spec={`<CrossSection project="${project.slug}">`}>
      <div className="xs-stack__pin site-container grid items-center gap-10 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div>
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">{text.eyebrow} · {project.title}</p>
          <h2 id="xs-stack-heading" className="max-w-md text-[clamp(2rem,4vw,3.25rem)] leading-tight tracking-tight">
            {text.heading}
          </h2>
          <ol className="xs-captions mt-10">
            {text.captions.map((caption, index) => {
              const names = stack(STEP_LAYERS[index]);
              return (
                <li key={caption.title} className="xs-caption">
                  <p className="font-mono text-xs text-signal">{String(index + 1).padStart(2, "0")} / 04</p>
                  <p className="mt-1 font-serif text-2xl md:text-3xl">{caption.title}</p>
                  <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{caption.text}</p>
                  {names.length > 0 ? (
                    <ul className="mt-4 flex max-w-sm flex-wrap gap-2 font-mono text-[11px] uppercase tracking-[0.08em]">
                      {names.map((name) => <li key={name} className="border border-border px-2 py-1">{name}</li>)}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>

        <CrossSectionScene
          cover={project.cover.src}
          tags={tags}
          api={stack(["api"])}
          data={stack(["data"])}
          delivery={stack(["delivery"])}
          live={project.links.live ? new URL(project.links.live).host : undefined}
        />
      </div>
    </section>
  );
}
