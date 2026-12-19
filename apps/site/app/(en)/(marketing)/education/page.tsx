import type { Metadata } from "next";

import { Education, NextPage } from "@/src/features/marketing";
import { PageIntro } from "@/src/components/public/PageIntro";
import { PageTransition } from "@/src/components/public/PageTransition";

export const metadata: Metadata = { title: "Education", alternates: { canonical: "/education", languages: { en: "/education", de: "/de/education" } } };

export default function EducationPage() {
  return (
    <PageTransition>
      <>
        <div className="site-container pt-16 md:pt-24"><PageIntro section="Background" title="Education" /></div>
        <Education />
        <NextPage href="/projects" label="Next · Projects" title="Things I've built and shipped" />
      </>
    </PageTransition>
  );
}
