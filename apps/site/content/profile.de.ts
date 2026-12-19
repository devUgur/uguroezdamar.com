import { ProfileSchema, type ProfileInput } from "@/src/content/profile";

/**
 * German translation of the published facts in `profile.ts`. It says nothing the English profile
 * does not: change both files together, and never let one silently stand in for the other.
 */
const profile: ProfileInput = {
  headline: "Ich entwickle Webprodukte von Anfang bis Ende, von der Oberfläche bis zur Infrastruktur.",
  bio:
    "Ich bin Full-Stack-Entwickler in Dortmund und bringe Webprodukte von der ersten Idee bis in den Betrieb. Beruflich habe ich Webanwendungen und REST-APIs entwickelt und die Auslieferung dahinter verantwortet. Ich arbeite mich schnell in neue Fachgebiete ein und erkläre komplexe technische Zusammenhänge verständlich. Ich arbeite mit TypeScript, Vue/Nuxt, Angular, React/Next.js, Node.js, Laravel/PHP und Python auf modernen Cloud-Plattformen. Daneben baue ich eine eigene Plattform für KI-Agenten, die Softwareentwicklung automatisieren.",
  experience: [
    {
      title: "Full-Stack-Entwickler und Projektleiter",
      organization: "Cherry Communication GmbH",
      location: "Dortmund",
      summary:
        "Von Konzeption und Design rasch in die Entwicklung gewechselt und zuletzt ein Inhouse-Startup mit voller Projektverantwortung geführt: Projektstrukturierung und Kostenangebote, Webanwendungen mit Vue/Nuxt und REST-APIs mit Node.js auf PostgreSQL und MongoDB sowie die gesamte IT-Infrastruktur einschließlich Sicherheit und der Deployment-Pipeline mit Jenkins und Git.",
      period: { from: 2024, to: 2025 },
    },
    {
      title: "Freiberuflicher Webentwickler",
      organization: "Selbstständig",
      location: "Dortmund",
      summary:
        "Responsive Websites für Dienstleistungsbetriebe, Corona-Testzentren und Hilfsorganisationen mit Vue, Nuxt und TypeScript umgesetzt, jedes Projekt von den Anforderungen der Kunden über Gestaltung und SEO bis zum Launch und zur laufenden Pflege.",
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
      note: "Akademische Grundlagen in Algorithmen und Datenstrukturen, Rechnerstrukturen, Logik, Informationssystemen, Softwaretechnik und Webtechnologien.",
      period: { from: 2016, to: 2024 },
    },
    {
      title: "Fachgebundene Hochschulreife",
      institution: "Kartal Anadolu Lisesi",
      note: "Abschlussnote 1,7.",
      period: { from: 2011, to: 2015 },
    },
  ],
};

export default ProfileSchema.parse(profile);
