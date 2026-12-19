import Link from "next/link";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";

/** The last block of a page: where to read on, as one large link across the container. */
export function NextPage({ href, label, title }: { href: string; label: string; title: string }) {
  return (
    <div className="site-container pb-20 md:pb-28">
      <Link href={href} transitionTypes={NAV_FORWARD} className="next-page group focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-ring">
        <span className="page-eyebrow">{label}</span>
        <span className="next-page__title">
          {title} <span className="text-signal" aria-hidden="true">→</span>
        </span>
      </Link>
    </div>
  );
}
