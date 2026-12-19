import type { Metadata } from "next";

import { About, NextPage } from "@/src/features/marketing";
import { Capabilities } from "@/src/features/home";
import { PageIntro } from "@/src/components/public/PageIntro";
import { PageTransition } from "@/src/components/public/PageTransition";

export const metadata: Metadata = { title: "About", alternates: { canonical: "/about", languages: { en: "/about", de: "/de/about" } } };

export default function AboutPage() {
  return (
    <PageTransition>
      <>
        <div className="site-container pt-16 md:pt-24"><PageIntro section="Profile" title="About" /></div>
        <About />
        <Capabilities />
        <div className="pt-20 md:pt-28"><NextPage href="/education" label="Next · Education" title="Foundations and continuous learning" /></div>
      </>
    </PageTransition>
  );
}
