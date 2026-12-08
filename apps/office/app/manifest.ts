import type { MetadataRoute } from "next";

/** The office as an installable web app: on an iPhone, Web Push works only from the home screen (PL6). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Office",
    short_name: "Office",
    description: "Das Büro der Agenten: was auf dich wartet, Mitarbeiter und Gespräche.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "de",
  };
}
