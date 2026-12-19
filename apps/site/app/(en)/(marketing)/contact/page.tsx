import { ContactDetails, ContactForm } from "@/src/features/contact";
import { PageIntro } from "@/src/components/public/PageIntro";
import type { Metadata } from "next";
import { PageTransition } from "@/src/components/public/PageTransition";

export const runtime = "nodejs";
export const metadata: Metadata = {
  title: "Contact",
  alternates: { canonical: "/contact", languages: { en: "/contact", de: "/de/contact" } },
};

type ContactPageProps = {
  searchParams?: Promise<{ sent?: string; error?: string }>;
};

export default async function ContactPage({ searchParams }: ContactPageProps) {
  const params = await searchParams;
  const initialSent = params?.sent === "true";
  const initialError = params?.error;

  return (
    <PageTransition>
      <div className="site-container py-16 md:py-24">
        <PageIntro
          section="Direct contact"
          title="Get in touch"
          description="For a question or a message about software work, send a message here or use the listed email address."
        />
        <div className="mt-12 grid grid-cols-1 items-start gap-14 md:mt-16 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4">
            <ContactDetails />
          </div>
          <div className="lg:col-span-7 lg:col-start-6">
            <h2 className="mb-8 font-serif text-3xl leading-tight tracking-tight md:text-4xl">Send a message</h2>
            <ContactForm initialSent={initialSent} initialError={initialError} />
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
