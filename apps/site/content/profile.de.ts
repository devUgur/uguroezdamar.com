import { ProfileSchema, type ProfileInput } from "@/src/content/profile";

/**
 * German translation of the published facts in `profile.ts`. It says nothing the English profile
 * does not: change both files together, and never let one silently stand in for the other.
 */
const profile: ProfileInput = {
  headline: "Ich entwickle Webprodukte von Anfang bis Ende, von der Oberfläche bis zur Infrastruktur.",
  bio:
    "Ich bin Full-Stack-Entwickler in Dortmund und bringe Webprodukte von der ersten Idee bis in den Betrieb. Beruflich habe ich Webanwendungen und REST-APIs entwickelt und die Auslieferung dahinter verantwortet. Ich arbeite mit TypeScript, Vue/Nuxt, Angular, React/Next.js, Node.js, Laravel/PHP und Python auf modernen Cloud-Plattformen. Daneben baue ich eine eigene Plattform für KI-Agenten, die Softwareentwicklung automatisieren.",
  experience: [
    {
      title: "Full-Stack-Entwickler · DevOps",
      organization: "Cherry Communication GmbH",
      location: "Dortmund",
      summary:
        "Webanwendungen mit Vue/Nuxt und REST-APIs mit Node.js auf PostgreSQL und MongoDB entwickelt. Verantwortlich für die Linux-basierte Build- und Deployment-Pipeline mit Jenkins und Git, von der lokalen Entwicklung bis in die Produktion.",
      period: { from: 2024, to: 2025 },
    },
    {
      title: "Freiberuflicher Webentwickler",
      organization: "Selbstständig",
      location: "Dortmund",
      summary:
        "Responsive Websites für kleine Unternehmen und Organisationen mit Vue, Next.js und TypeScript umgesetzt, jedes Projekt von den Anforderungen der Kunden über Gestaltung und SEO bis zum Launch.",
      period: { from: 2022, to: 2024 },
    },
  ],
  education: [
    {
      title: "Eigenständige Weiterbildung in der Praxis",
      location: "Dortmund",
      note: "Laufende, praktische Arbeit an KI-Agentensystemen, Edge- und Cloud-Infrastruktur und der Architektur großer TypeScript-Codebasen, angewendet in eigenen Plattformprojekten.",
      period: { from: 2024, ongoing: true },
    },
    {
      title: "Studium der Informatik",
      institution: "Technische Universität Dortmund",
      location: "Dortmund",
      note: "Akademische Grundlagen in Algorithmen, Datenstrukturen, Softwaretechnik und Datenbanksystemen.",
      period: { from: 2016, to: 2024 },
    },
  ],
};

export default ProfileSchema.parse(profile);
