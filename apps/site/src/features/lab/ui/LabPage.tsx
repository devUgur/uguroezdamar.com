import Link from "next/link";
import profile from "@/content/profile";
import { getProjects } from "@/src/content/projects";
import { labFontVariables } from "../fonts";
import { ACCENTS, TYPE_VARIANTS, pickAccent, pickVariant } from "../variants";
import { Specimen } from "./Specimen";

interface LabPageProps {
  type?: string;
  accent?: string;
}

function choiceClass(active: boolean) {
  return active
    ? "border-foreground bg-foreground text-background"
    : "border-border text-foreground hover:border-foreground";
}

/** R4 phase 0: the owner compares typefaces and accents on real content, light and dark side by side. */
export async function LabPage({ type, accent: accentId }: LabPageProps) {
  const variant = pickVariant(type);
  const accent = pickAccent(accentId);
  const projects = await getProjects({ locale: "en" });
  const feature = projects.find((project) => project.cover) ?? null;
  const index = projects.filter((project) => project !== feature).slice(0, 4);
  const bio = profile.bio?.split(". ").slice(0, 2).join(". ").concat(".") ?? "";

  const href = (next: { type?: string; accent?: string }) =>
    `/lab?type=${next.type ?? variant.id}&accent=${next.accent ?? accent.id}`;

  return (
    <main className={`${labFontVariables} min-h-dvh bg-background font-mono text-foreground`}>
      <header className="sticky top-0 z-10 flex flex-col gap-4 border-b border-border bg-background/95 px-6 py-5 backdrop-blur md:px-10">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-mono text-sm uppercase tracking-[0.16em]">R4 · Phase 0 · Richtung wählen</h1>
          <p className="text-xs text-muted-foreground">Nur lokal · {variant.fonts}</p>
        </div>
        <nav aria-label="Schrift" className="flex flex-wrap gap-2 text-xs">
          {TYPE_VARIANTS.map((option) => (
            <Link key={option.id} href={href({ type: option.id })} aria-current={option.id === variant.id ? "page" : undefined} className={`inline-flex min-h-9 items-center border px-3 ${choiceClass(option.id === variant.id)}`}>
              {option.label}
            </Link>
          ))}
        </nav>
        <nav aria-label="Akzent" className="flex flex-wrap gap-2 text-xs">
          {ACCENTS.map((option) => (
            <Link key={option.id} href={href({ accent: option.id })} aria-current={option.id === accent.id ? "page" : undefined} className={`inline-flex min-h-9 items-center border px-3 ${choiceClass(option.id === accent.id)}`}>
              {option.label}
            </Link>
          ))}
        </nav>
        <p className="max-w-3xl text-xs leading-5 text-muted-foreground">{variant.character}</p>
      </header>

      <div className="grid xl:grid-cols-2">
        <Specimen variant={variant} accent={accent} theme="light" feature={feature} index={index} bio={bio} />
        <Specimen variant={variant} accent={accent} theme="dark" feature={feature} index={index} bio={bio} />
      </div>
    </main>
  );
}
