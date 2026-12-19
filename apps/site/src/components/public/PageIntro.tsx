import Link from "next/link";

/**
 * The header of every subpage: eyebrow (with an optional way back), the title large in the display face,
 * the accent hairline that cuts under it, and the lede stepped in under the title's right half.
 */
export function PageIntro({ section, title, description, backHref, backLabel }: {
  section: string;
  title: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <header className="page-intro">
      <p className="page-eyebrow page-intro__eyebrow">
        {backHref ? <><Link href={backHref} className="link-underline">{backLabel}</Link><span aria-hidden="true" className="mx-2">/</span></> : null}
        {section}
      </p>
      <h1 className="page-title">{title}</h1>
      <i className="page-intro__cut" aria-hidden="true" />
      {description ? <p className="page-lede">{description}</p> : null}
    </header>
  );
}
