import Image from "next/image";
import type { Project } from "@/src/content/projects";
import { THEME_PANEL, type Accent, type TypeVariant } from "../variants";

const LAYERS = ["Interface", "Components", "API & Data", "Delivery"] as const;

interface SpecimenProps {
  variant: TypeVariant;
  accent: Accent;
  theme: "light" | "dark";
  /** A published project with an approved cover. */
  feature: Project | null;
  index: Project[];
  bio: string;
}

/** One theme's worth of the proposed home page, condensed to its typographic moments. */
export function Specimen({ variant, accent, theme, feature, index, bio }: SpecimenProps) {
  const { display, text, mono } = variant;
  return (
    <div className={THEME_PANEL[theme]}>
      <div className={`${accent.scope[theme]} ${text} bg-background text-foreground`}>
        <div className="flex flex-col gap-20 px-6 py-14 md:px-10">
          <p className={`${mono} text-xs uppercase tracking-[0.16em] text-muted-foreground`}>
            {theme === "dark" ? "Dunkel" : "Hell"} · {variant.label} · {accent.label}
          </p>

          {/* Akt 1: Intro with the cut line through the name */}
          <section className="flex flex-col gap-8">
            <p className={`${mono} text-xs uppercase tracking-[0.16em] text-muted-foreground`}>01 / Intro</p>
            <h2 className="group/name relative cursor-default">
              <span className={`${display} ${variant.kinetic} block text-[clamp(3.5rem,9vw,8.5rem)] leading-[0.9] tracking-[-0.04em]`}>
                Ugur
                <br />
                Özdamar
              </span>
              <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-[2px] bg-(--lab-accent)" />
            </h2>
            {variant.kineticNote ? <p className={`${mono} text-[11px] text-muted-foreground`}>{variant.kineticNote}</p> : null}
            <p className={`${display} max-w-xl text-[clamp(1.6rem,3vw,2.4rem)] leading-tight tracking-tight`}>
              I build the whole thing — from the <em className="text-(--lab-accent) not-italic">pixel</em> to the server.
            </p>
            <p className="max-w-xl text-base leading-7 text-muted-foreground">{bio}</p>
          </section>

          {/* Akt 2: the layers of a product */}
          <section className="flex flex-col gap-6">
            <p className={`${mono} text-xs uppercase tracking-[0.16em] text-muted-foreground`}>02 / Querschnitt</p>
            <p className={`${display} max-w-lg text-[clamp(1.8rem,3.4vw,2.8rem)] leading-[1.05] tracking-tight`}>
              Every product has layers. I work on all of them.
            </p>
            <ol className={`${mono} grid grid-cols-2 gap-px bg-border text-xs sm:grid-cols-4`}>
              {LAYERS.map((layer, position) => (
                <li key={layer} className="flex flex-col gap-6 bg-background p-4">
                  <span className="text-(--lab-accent)">{String(position + 1).padStart(2, "0")}</span>
                  <span className="uppercase tracking-widest">{layer}</span>
                </li>
              ))}
            </ol>
          </section>

          {/* Akt 3: one project and the index */}
          {feature?.cover ? (
            <section className="flex flex-col gap-6">
              <p className={`${mono} text-xs uppercase tracking-[0.16em] text-muted-foreground`}>03 / Gebaut und ausgeliefert</p>
              <div className="relative aspect-[3/2] overflow-hidden border border-border bg-surface">
                <Image src={feature.cover.src} alt={feature.cover.alt} fill sizes="(min-width: 1280px) 45vw, 90vw" className="object-contain p-6" />
              </div>
              <div className={`${mono} flex items-center gap-3 border-b border-border pb-3 text-xs uppercase tracking-widest text-muted-foreground`}>
                <span className="text-(--lab-accent)">01</span>
                <span>{feature.category}</span>
              </div>
              <h3 className={`${display} text-4xl tracking-tight`}>{feature.title}</h3>
              <p className="max-w-lg text-sm leading-7 text-muted-foreground">{feature.summary}</p>
              <p className={`${mono} text-[11px] text-muted-foreground`}>{feature.technologies.join(" · ")}</p>
            </section>
          ) : null}

          <ol className="flex flex-col">
            {index.map((project, position) => (
              <li key={project.slug} className="group/row flex items-baseline gap-6 border-b border-transparent py-2 hover:border-(--lab-accent)">
                <span className={`${mono} w-6 text-xs text-muted-foreground`}>{String(position + 1).padStart(2, "0")}</span>
                <span className={`${display} flex-1 text-[clamp(1.8rem,3.4vw,2.8rem)] leading-tight tracking-tight transition-colors group-hover/row:text-(--lab-accent)`}>
                  {project.title}
                </span>
                <span className={`${mono} hidden text-xs text-muted-foreground sm:inline`}>{project.category}</span>
              </li>
            ))}
          </ol>

          {/* Akt 6: contact finale on the accent */}
          <section className={`${accent.onAccent[theme]} -mx-6 flex flex-col gap-6 bg-(--lab-accent) px-6 py-16 md:-mx-10 md:px-10`}>
            <p className={`${mono} text-xs uppercase tracking-[0.16em] opacity-80`}>06 / Kontakt</p>
            <p className={`${display} text-[clamp(2.4rem,6vw,5rem)] leading-[1] tracking-[-0.03em]`}>
              Got something that needs building?
            </p>
            <p className={`${mono} text-xs uppercase tracking-widest opacity-80`}>Dortmund, Germany · github.com/devUgur</p>
          </section>
        </div>
      </div>
    </div>
  );
}
