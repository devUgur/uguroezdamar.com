import Link from "next/link";

import profile from "@/content/profile";
import germanProfile from "@/content/profile.de";
import { byRecency, formatYears, hasEducation } from "@/src/content/profile";
import { type Locale } from "@/src/features/navigation/copy";

interface EducationProps {
  /** Position in a sequence of sections, e.g. "04". */
  number?: string;
  /** Leaves an empty list out instead of saying that nothing is published. */
  hideWhenEmpty?: boolean;
  locale?: Locale;
}

const TEXT = {
  en: { label: "Education", heading: "Foundations and continuous learning", present: "Present", empty: "No education entries have been published yet.", details: "Education details" },
  de: { label: "Ausbildung", heading: "Fundament und Weiterbildung", present: "heute", empty: "Es wurden noch keine Ausbildungsstationen veröffentlicht.", details: "Details zur Ausbildung" },
} as const;

/** Each station as a row in the same grammar as the profile: years in the display face, then title, place and note. */
export function Education({ number, hideWhenEmpty = false, locale = "en" }: EducationProps) {
  const de = locale === "de";
  const text = TEXT[locale];
  const localizedProfile = de ? germanProfile : profile;
  if (hideWhenEmpty && !hasEducation(localizedProfile)) return null;
  const education = byRecency(localizedProfile.education);

  if (!hasEducation(localizedProfile)) {
    return (
      <section id="education" className="site-container pb-16 md:pb-24" aria-label={text.label}>
        <p className="max-w-xl border-y border-border py-5 text-sm leading-6 text-muted-foreground">{text.empty}</p>
      </section>
    );
  }

  return (
    <section id="education" aria-labelledby="education-heading" className="site-section pt-0 md:pt-0">
      <div className="site-container">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 id="education-heading" className="page-eyebrow">
            {number ? <>{number} <span className="mx-2" aria-hidden="true">/</span></> : null}
            {text.heading}
          </h2>
          <span className="page-eyebrow" aria-hidden="true">{String(education.length).padStart(2, "0")}</span>
        </div>
        <ol className="editorial-list">
          {education.map((item) => (
            <li key={`${item.period.from}-${item.title}`} className="profile-row grid gap-3 py-7 md:grid-cols-12 md:gap-8 md:py-10">
              <span className="profile-row__years md:col-span-4">{formatYears(item.period, text.present)}</span>
              <div className="md:col-span-7 md:col-start-6">
                <h3 className="font-serif text-2xl leading-tight md:text-3xl">{item.title}</h3>
                {item.institution || item.location ? (
                  <p className="mt-2 font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                    {[item.institution, item.location].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {item.note ? <p className="mt-4 max-w-2xl text-sm leading-7 text-muted-foreground md:text-base">{item.note}</p> : null}
              </div>
            </li>
          ))}
        </ol>
        {number ? (
          <Link href={de ? "/de/education" : "/education"} className="link-underline mt-7 inline-flex min-h-11 items-center gap-3 font-mono text-xs uppercase tracking-[0.13em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
            {text.details} <span aria-hidden="true">↗</span>
          </Link>
        ) : null}
      </div>
    </section>
  );
}

export default Education;
