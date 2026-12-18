import type { Project } from "@/src/content/projects";

export type Layer = "interface" | "components" | "api" | "data" | "delivery";

/** Which layer a technology belongs to, by its name without a year ("Vue 3 (2022)" is "Vue 3"). Unknown names stay unsorted. */
const LAYER_OF: Record<string, Layer> = {
  "Next.js": "interface",
  React: "interface",
  Angular: "interface",
  Vue: "interface",
  "Vue 3": "interface",
  Nuxt: "interface",
  "Nuxt 3": "interface",
  SVG: "interface",
  Astro: "interface",
  "Tailwind CSS": "interface",
  TypeScript: "components",
  "shadcn/ui": "components",
  Vuex: "components",
  Pinia: "components",
  GSAP: "components",
  Hono: "api",
  Mastra: "api",
  "Node.js": "api",
  Express: "api",
  Laravel: "api",
  PHP: "api",
  Python: "api",
  "Socket.IO": "api",
  "Vercel AI SDK": "api",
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
  Jenkins: "delivery",
  Modal: "delivery",
};

export const LAYERS: readonly Layer[] = ["interface", "components", "api", "data", "delivery"];

/** The project's own technologies, sorted into layers; a layer without one of them is left out. */
export function projectLayers(project: Project): Array<{ layer: Layer; names: string[] }> {
  return LAYERS.map((layer) => ({ layer, names: project.technologies.filter((name) => LAYER_OF[name.replace(/ \(\d{4}\)$/, "")] === layer) })).filter(
    (entry) => entry.names.length > 0,
  );
}
