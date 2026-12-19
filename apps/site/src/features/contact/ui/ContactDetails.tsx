import { type Locale } from "@/src/features/navigation/copy";

const TEXT = {
  en: { label: "Contact details", email: "Email", place: "Location", placeValue: "Dortmund, Germany", profiles: "Profiles" },
  de: { label: "Kontaktangaben", email: "E-Mail", place: "Standort", placeValue: "Dortmund, Deutschland", profiles: "Profile" },
} as const;

const linkClass = "link-underline inline-flex min-h-11 items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** Address, place and profiles as the same mono fact column the case studies use. */
export function ContactDetails({ locale = "en" }: { locale?: Locale }) {
  const text = TEXT[locale];
  return (
    <dl className="case-facts" aria-label={text.label}>
      <div className="case-facts__row">
        <dt>{text.email}</dt>
        <dd><a href="mailto:ugur.oezdamar@itc-studenten.de" className={linkClass}>ugur.oezdamar@itc-studenten.de</a></dd>
      </div>
      <div className="case-facts__row">
        <dt>{text.place}</dt>
        <dd>{text.placeValue}</dd>
      </div>
      <div className="case-facts__row">
        <dt>{text.profiles}</dt>
        <dd>
          <a href="https://github.com/devUgur" target="_blank" rel="noopener noreferrer" className={linkClass}>
            GitHub <span aria-hidden="true">↗</span>
          </a>
        </dd>
      </div>
    </dl>
  );
}
