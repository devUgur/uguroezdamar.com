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
    // The colour of the logo's ground: the splash screen and the bar of the installed app.
    background_color: "#111111",
    theme_color: "#111111",
    // The logo itself (apps/site/app/icon.svg), as it is and rendered to the sizes a home screen asks for.
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
