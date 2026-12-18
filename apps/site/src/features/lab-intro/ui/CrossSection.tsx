import Image from "next/image";

import type { Project } from "@/src/content/projects";

/** Which layer a technology belongs to. Only names that appear in the project's own frontmatter are shown. */
const LAYER_OF: Record<string, "api" | "data" | "delivery"> = {
  Hono: "api",
  Mastra: "api",
  "Node.js": "api",
  Express: "api",
  "PostgreSQL (Neon)": "data",
  PostgreSQL: "data",
  "Drizzle ORM": "data",
  MongoDB: "data",
  "Cloudflare Workers": "delivery",
  Vercel: "delivery",
  Docker: "delivery",
};

const CAPTIONS = [
  { number: "01", title: "Interface", text: "What people see and touch: the screen, its states, its flow." },
  { number: "02", title: "Components", text: "The same screen as parts: layout, navigation, cells that repeat." },
  { number: "03", title: "API & Data", text: "Behind every part, an endpoint and a table." },
  { number: "04", title: "Delivery", text: "Built, tested, deployed — and kept running." },
] as const;

/**
 * One real product, taken apart while the reader scrolls: its screen tilts, then splits into the four
 * layers it is made of. The stage is pinned; the layers come from the project's own cover and stack.
 */
export function CrossSection({ project }: { project: Project }) {
  if (!project.cover) return null;
  const byLayer = (layer: "api" | "data" | "delivery") => project.technologies.filter((name) => LAYER_OF[name] === layer);

  return (
    <section className="xs-stack" aria-labelledby="xs-stack-heading">
      <div className="xs-stack__pin site-container grid items-center gap-10 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div>
          <p className="mb-4 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">Cross-section · {project.title}</p>
          <h2 id="xs-stack-heading" className="max-w-md text-[clamp(2rem,4vw,3.25rem)] leading-tight tracking-tight">
            Every product has layers. I work on all of them.
          </h2>
          <ol className="xs-captions mt-10">
            {CAPTIONS.map((caption) => (
              <li key={caption.number} className="xs-caption">
                <p className="font-mono text-xs text-muted-foreground">{caption.number}</p>
                <p className="mt-1 font-serif text-2xl md:text-3xl">{caption.title}</p>
                <p className="mt-2 max-w-sm text-sm leading-6 text-muted-foreground">{caption.text}</p>
              </li>
            ))}
          </ol>
        </div>

        <div className="xs-scene" aria-hidden="true">
          <div className="xs-layers">
            <div className="xs-layer xs-layer--4">
              <span className="xs-layer__tag">04 Delivery</span>
              <div className="flex h-full flex-col justify-end gap-2 p-[6%] font-mono text-xs">
                {byLayer("delivery").map((name) => <span key={name}>{name}</span>)}
                {project.links.live ? (
                  <span className="xs-live">{new URL(project.links.live).host} · live</span>
                ) : null}
              </div>
            </div>
            <div className="xs-layer xs-layer--3">
              <span className="xs-layer__tag">03 API &amp; Data</span>
              <div className="grid h-full grid-cols-2 content-center gap-3 p-[8%] font-mono text-xs">
                {[...byLayer("api"), ...byLayer("data")].map((name) => (
                  <span key={name} className="xs-node">{name}</span>
                ))}
              </div>
            </div>
            <div className="xs-layer xs-layer--2">
              <span className="xs-layer__tag">02 Components</span>
              <div className="xs-wire">
                <i className="xs-wire__bar" />
                <i className="xs-wire__side" />
                <div className="xs-wire__grid">
                  {Array.from({ length: 35 }, (_, cell) => <i key={cell} />)}
                </div>
              </div>
            </div>
            <div className="xs-layer xs-layer--1">
              <span className="xs-layer__tag">01 Interface</span>
              <Image src={project.cover.src} alt="" fill sizes="(max-width: 767px) 90vw, 40rem" className="object-cover object-top" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
