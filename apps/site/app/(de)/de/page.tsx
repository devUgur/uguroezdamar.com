import profile from "@/content/profile.de";
import { hasAbout, hasEducation } from "@/src/content/profile";
import { Hero, CrossSection, Work, Capabilities, Contact } from "@/src/features/home";
import { getFeaturedProjects } from "@/src/content/projects";
import { About, Education } from "@/src/features/marketing";
import type { Metadata } from "next";
import { PageTransition } from "@/src/components/public/PageTransition";

export const metadata: Metadata = { title: { absolute: "Ugur Özdamar — Softwareentwicklung" }, alternates: { canonical: "/de", languages: { en: "/", de: "/de" } } };

export default async function GermanHomePage() {
  const crossSection = (await getFeaturedProjects({ locale: "de" })).find((project) => project.cover);
  const sections = [
    { key: "work", Section: Work, shown: true },
    { key: "capabilities", Section: Capabilities, shown: true },
    { key: "about", Section: About, shown: hasAbout(profile) },
    { key: "education", Section: Education, shown: hasEducation(profile) },
    { key: "contact", Section: Contact, shown: true },
  ].filter((section) => section.shown);

  return <PageTransition><Hero locale="de" />{crossSection ? <CrossSection project={crossSection} locale="de" /> : null}{sections.map(({ key, Section }, index) => <div key={key} data-spec={`<${key[0].toUpperCase()}${key.slice(1)}>`} className="xs-spec--inset"><Section number={String(index + 2).padStart(2, "0")} locale="de" /></div>)}</PageTransition>;
}
