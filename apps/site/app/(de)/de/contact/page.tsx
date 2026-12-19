import type { Metadata } from "next";
import { ContactDetails, ContactForm } from "@/src/features/contact";
import { PageIntro } from "@/src/components/public/PageIntro";
import { PageTransition } from "@/src/components/public/PageTransition";

export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Kontakt",
  alternates: { canonical: "/de/contact", languages: { en: "/contact", de: "/de/contact" } },
};

type ContactPageProps = {
  searchParams?: Promise<{ sent?: string; error?: string }>;
};

export default async function GermanContactPage({ searchParams }: ContactPageProps) {
  const params = await searchParams;
  const initialSent = params?.sent === "true";
  const initialError = params?.error;

  return (
    <PageTransition>
      <div className="site-container py-16 md:py-24">
        <PageIntro
          section="Direkter Kontakt"
          title="Kontakt aufnehmen"
          description="Für Fragen oder Nachrichten zu Softwareprojekten können Sie dieses Formular oder die angegebene E-Mail-Adresse nutzen."
        />
        <div className="mt-12 grid grid-cols-1 items-start gap-14 md:mt-16 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4">
            <ContactDetails locale="de" />
          </div>
          <div className="lg:col-span-7 lg:col-start-6">
            <h2 className="mb-8 font-serif text-3xl leading-tight tracking-tight md:text-4xl">Nachricht senden</h2>
            <ContactForm locale="de" initialSent={initialSent} initialError={initialError} />
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
