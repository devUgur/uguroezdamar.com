import { ProfileSchema, type ProfileInput } from "@/src/content/profile";

/**
 * Public professional profile. Sourced from the October 2026 CV.
 * Do not add private contact details, unpublished project claims, or a degree that was not awarded.
 * The planned dual degree is not listed as completed or currently enrolled.
 */
const profile: ProfileInput = {
  headline: "I build web products end to end, from the interface to the infrastructure.",
  bio:
    "I'm a full-stack developer based in Dortmund who takes web products from first idea to production. Professionally I have built web applications and REST APIs and been responsible for the delivery pipeline behind them. I work with TypeScript, Vue/Nuxt, Angular, React/Next.js, Node.js, Laravel/PHP and Python on modern cloud platforms. Alongside that, I'm building my own platform for AI agents that automate software development.",
  experience: [
    {
      title: "Full-stack Developer · DevOps",
      organization: "Cherry Communication GmbH",
      location: "Dortmund",
      summary:
        "Built web applications with Vue/Nuxt and REST APIs with Node.js on PostgreSQL and MongoDB. Responsible for the Linux-based build and deployment pipeline with Jenkins and Git, from local development to production.",
      period: { from: 2024, to: 2025 },
    },
    {
      title: "Freelance Web Developer",
      organization: "Independent",
      location: "Dortmund",
      summary:
        "Delivered responsive websites for small businesses and organizations with Vue, Next.js and TypeScript, taking each project from client requirements through design and SEO to launch.",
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
      note: "Academic foundations in algorithms, data structures, software engineering and database systems.",
      period: { from: 2016, to: 2024 },
    },
  ],
};

export default ProfileSchema.parse(profile);
