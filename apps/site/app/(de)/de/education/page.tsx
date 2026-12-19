import type { Metadata } from "next";

import { Education, NextPage } from "@/src/features/marketing";
import { PageIntro } from "@/src/components/public/PageIntro";
import { PageTransition } from "@/src/components/public/PageTransition";

export const metadata: Metadata = { title: "Ausbildung", alternates: { canonical: "/de/education", languages: { en: "/education", de: "/de/education" } } };

export default function GermanEducationPage() {
  return (
    <PageTransition>
      <>
        <div className="site-container pt-16 md:pt-24"><PageIntro section="Werdegang" title="Ausbildung" /></div>
        <Education locale="de" />
        <NextPage href="/de/projects" label="Weiter · Projekte" title="Gebaut und ausgeliefert" />
      </>
    </PageTransition>
  );
}
