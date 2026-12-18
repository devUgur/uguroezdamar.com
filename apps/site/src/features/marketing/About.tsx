import Link from "next/link";

import profile from "@/content/profile";
import germanProfile from "@/content/profile.de";
import { byRecency, formatYears, hasAbout } from "@/src/content/profile";
import { type Locale } from "@/src/features/navigation/copy";

interface AboutProps {
  /** Position in a sequence of sections, e.g. "03". */
  number?: string;
  /** Leaves an empty profile out instead of saying that nothing is published. */
  hideWhenEmpty?: boolean;
  locale?: Locale;
}

const TEXT = {
  en: { profile: "Profile", experience: "Experience", present: "Present", list: "Career experience", empty: "Profile details have not been published yet.", more: "More about Ugur" },
  de: { profile: "Profil", experience: "Erfahrung", present: "heute", list: "Berufserfahrung", empty: "Es wurden noch keine Profilinformationen veröffentlicht.", more: "Mehr über Ugur" },
} as const;

/**
 * The profile, set like an editorial page: the headline large in the display face, the bio beside its label,
 * then each position as a row whose years stand in the display face too.
 */
export function About({ number, hideWhenEmpty = false, locale = "en" }: AboutProps) {
  const de = locale === "de";
  const text = TEXT[locale];
  const localizedProfile = de ? germanProfile : profile;
  if (hideWhenEmpty && !hasAbout(localizedProfile)) return null;
  const experience = byRecency(localizedProfile.experience);

  if (!hasAbout(localizedProfile)) {
    return (
      <section id="about" className="site-container pb-16 md:pb-24" aria-label={text.profile}>
        <p className="max-w-xl border-y border-border py-5 text-sm leading-6 text-muted-foreground">{text.empty}</p>
      </section>
    );
  }

  return (
    <section id="about" aria-labelledby="profile-heading" className="site-section pt-0 md:pt-0">
      <div className="site-container">
        {localizedProfile.headline ? (
          <p className="reveal max-w-[22ch] font-serif text-[clamp(2rem,4.6vw,4.25rem)] leading-[1.06] tracking-[-0.035em]">
            {localizedProfile.headline}
          </p>
        ) : null}

        <div className="mt-14 grid gap-6 border-t border-border pt-8 md:mt-20 md:grid-cols-12 md:gap-8">
          <h2 id="profile-heading" className="page-eyebrow md:col-span-4">
            {number ? <>{number} <span className="mx-2" aria-hidden="true">/</span></> : null}
            {text.profile}
          </h2>
          <div className="md:col-span-7 md:col-start-6">
            {localizedProfile.bio ? <p className="text-base leading-7 text-muted-foreground md:text-lg md:leading-8">{localizedProfile.bio}</p> : null}
            {number ? (
              <Link href={de ? "/de/about" : "/about"} className="link-underline mt-7 inline-flex min-h-11 items-center gap-3 font-mono text-xs uppercase tracking-[0.13em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                {text.more} <span aria-hidden="true">↗</span>
              </Link>
            ) : null}
          </div>
        </div>

        {experience.length > 0 ? (
          <div className="mt-16 md:mt-24">
            <h3 className="page-eyebrow mb-4 flex items-baseline justify-between">
              <span>{text.experience}</span>
              <span aria-hidden="true">{String(experience.length).padStart(2, "0")}</span>
            </h3>
            <ol aria-label={text.list} className="editorial-list">
              {experience.map((item) => (
                <li key={`${item.period.from}-${item.title}`} className="profile-row grid gap-3 py-7 md:grid-cols-12 md:gap-8 md:py-10">
                  <span className="profile-row__years md:col-span-4">{formatYears(item.period, text.present)}</span>
                  <div className="md:col-span-7 md:col-start-6">
                    <h4 className="font-serif text-2xl leading-tight md:text-3xl">{item.title}</h4>
                    {item.organization || item.location ? (
                      <p className="mt-2 font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
                        {[item.organization, item.location].filter(Boolean).join(" · ")}
                      </p>
                    ) : null}
                    {item.summary ? <p className="mt-4 max-w-2xl text-sm leading-7 text-muted-foreground md:text-base md:leading-7">{item.summary}</p> : null}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default About;
