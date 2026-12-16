import { ProfileSchema, type ProfileInput } from "@/src/content/profile";

/**
 * German translation of the published facts in `profile.ts`. It says nothing the English profile
 * does not: change both files together, and never let one silently stand in for the other.
 */
const profile: ProfileInput = {
  headline: "Ich arbeite über Oberflächen, APIs, Daten und Auslieferung hinweg.",
  bio:
    "Ich bin Full-Stack-Entwickler in Dortmund und habe beruflich Webanwendungen entwickelt und Entwicklungsinfrastruktur betreut. Ich arbeite mit TypeScript, Vue/Nuxt, React/Next.js, Node.js, Python und Cloud-Werkzeugen und baue eigene Projekte rund um die Automatisierung von Softwareentwicklung.",
  experience: [
    {
      title: "Full-Stack-Entwickler (Vollzeit, mit DevOps-Verantwortung)",
      organization: "Cherry Communication GmbH",
      location: "Dortmund",
      summary:
        "Webanwendungen mit Vue/Nuxt und REST-APIs mit Node.js entwickelt, PostgreSQL und MongoDB angebunden und Linux-basierte Entwicklungs- und Deployment-Abläufe mit Jenkins und Git aufgebaut.",
      period: { from: 2024, to: 2025 },
    },
    {
      title: "Freiberuflicher Webentwickler",
      organization: "Selbstständig",
      location: "Dortmund",
      summary:
        "Responsive Websites für kleine Unternehmen und Organisationen mit Vue, Next.js und TypeScript konzipiert und veröffentlicht; SEO und Anforderungen direkt mit den Kunden abgestimmt.",
      period: { from: 2022, to: 2024 },
    },
  ],
  education: [
    {
      title: "Studium der Informatik (ohne Abschluss)",
      institution: "Technische Universität Dortmund",
      location: "Dortmund",
      note: "Studienleistungen im Bachelor; kein Abschluss erworben.",
      period: { from: 2016, to: 2024 },
    },
  ],
};

export default ProfileSchema.parse(profile);
