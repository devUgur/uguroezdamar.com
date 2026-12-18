import profile from "@/content/profile";
import { hasAbout, hasEducation } from "@/src/content/profile";
import { getFeaturedProjects } from "@/src/content/projects";
import { Hero, CrossSection, Work, Capabilities, Contact } from "@/src/features/home";
import { About, Education } from "@/src/features/marketing";
import type { Metadata } from "next";
import { PageTransition } from "@/src/components/public/PageTransition";

export const metadata: Metadata = {
  title: { absolute: "Ugur Özdamar — Software Engineering" },
  description: "Software Engineering · Digital Products. Full-stack development, scalable applications, and thoughtful engineering by Ugur Özdamar.",
  alternates: { canonical: "/", languages: { en: "/", de: "/de" } },
};

export default async function HomePage() {
  // Project drafts are visible in local development only, never in a production
  // build. Avoid promoting an empty "Selected work" section on the public site.
  const featured = await getFeaturedProjects();
  const hasFeaturedWork = featured.length > 0;
  // The cross-section takes apart the first featured project that has an approved cover.
  const crossSection = featured.find((project) => project.cover);
  const sections = [
    { key: "work", Section: Work, shown: hasFeaturedWork },
    { key: "capabilities", Section: Capabilities, shown: true },
    { key: "about", Section: About, shown: hasAbout(profile) },
    { key: "education", Section: Education, shown: hasEducation(profile) },
    { key: "contact", Section: Contact, shown: true },
  ].filter((section) => section.shown);

  return (
    <PageTransition>
      <Hero />
      {crossSection ? <CrossSection project={crossSection} /> : null}
      {sections.map(({ key, Section }, index) => (
        // The wrapper only names the component for the page's blueprint view (B).
        <div key={key} data-spec={`<${key[0].toUpperCase()}${key.slice(1)}>`} className="xs-spec--inset">
          <Section number={String(index + 2).padStart(2, "0")} />
        </div>
      ))}
    </PageTransition>
  );
}
