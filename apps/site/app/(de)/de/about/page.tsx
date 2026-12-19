import type { Metadata } from "next";

import { About, NextPage } from "@/src/features/marketing";
import { Capabilities } from "@/src/features/home";
import { PageIntro } from "@/src/components/public/PageIntro";
import { PageTransition } from "@/src/components/public/PageTransition";

export const metadata: Metadata = { title: "Über mich", alternates: { canonical: "/de/about", languages: { en: "/about", de: "/de/about" } } };

export default function GermanAboutPage() {
  return (
    <PageTransition>
      <>
        <div className="site-container pt-16 md:pt-24"><PageIntro section="Profil" title="Über mich" /></div>
        <About locale="de" />
        <Capabilities locale="de" />
        <div className="pt-20 md:pt-28"><NextPage href="/de/education" label="Weiter · Ausbildung" title="Fundament und Weiterbildung" /></div>
      </>
    </PageTransition>
  );
}
