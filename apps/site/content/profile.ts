import { ProfileSchema, type ProfileInput } from "@/src/content/profile";

/**
 * Public professional profile. Sourced from the October 2026 CV.
 * Do not add private contact details, unpublished project claims, or a degree that was not awarded.
 * The planned dual degree is not listed as completed or currently enrolled.
 */
const profile: ProfileInput = {
  headline: "I build web products end to end, from the interface to the infrastructure.",
  bio:
    "I'm a full-stack developer based in Dortmund who takes web products from first idea to production. Professionally I have built web applications and REST APIs and been responsible for the delivery pipeline behind them. I get up to speed quickly in new domains and explain complex technical topics clearly. I work with TypeScript, Vue/Nuxt, Angular, React/Next.js, Node.js, Laravel/PHP and Python on modern cloud platforms. Alongside that, I'm building my own platform for AI agents that automate software development.",
  experience: [
    {
      title: "Full-stack Developer & Project Lead",
      organization: "Cherry Communication GmbH",
      location: "Dortmund",
      summary:
        "Moved from concept and design into development and went on to lead an in-house startup with full project responsibility: project planning and cost proposals, web applications with Vue/Nuxt and Node.js REST APIs on PostgreSQL and MongoDB, and the entire IT infrastructure, including security and the Jenkins and Git deployment pipeline.",
      period: { from: 2024, to: 2025 },
    },
    {
      title: "Freelance Web Developer",
      organization: "Independent",
      location: "Dortmund",
      summary:
        "Delivered responsive websites for service businesses, COVID-19 test centres and non-profit organizations with Vue, Nuxt and TypeScript, taking each project from client requirements through design and SEO to launch and ongoing care.",
      period: { from: 2022, to: 2024 },
    },
  ],
  education: [
    {
      title: "Independent engineering practice",
      location: "Dortmund",
      note: "Continuous, hands-on work on AI agent systems, edge and cloud infrastructure, and the architecture of large TypeScript codebases, applied in my own platform projects.",
      period: { from: 2024, ongoing: true },
    },
    {
      title: "Computer Science studies",
      institution: "TU Dortmund University",
      location: "Dortmund",
      note: "Academic foundations in algorithms and data structures, computer architecture, logic, information systems, software engineering and web technologies.",
      period: { from: 2016, to: 2024 },
    },
    {
      title: "University entrance qualification",
      institution: "Kartal Anadolu Lisesi",
      note: "Final grade 1.7.",
      period: { from: 2011, to: 2015 },
    },
  ],
};

export default ProfileSchema.parse(profile);
