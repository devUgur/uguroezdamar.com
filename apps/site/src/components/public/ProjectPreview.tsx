import type { ReactNode } from "react";

/**
 * The running deployment inside the browser frame of a cover. The page is laid out at desktop width and scaled down
 * in CSS, so it reads like a screenshot that is always current. Without `interactive` it is a picture: no focus, no
 * pointer, hidden from assistive technology, because the card around it already links to the case study.
 */
export function ProjectPreview({ url, title, interactive = false, eager = false, fallback }: { url: string; title: string; interactive?: boolean; eager?: boolean; fallback?: ReactNode }) {
  return (
    <div className="project-cover__browser">
      <div className="project-cover__browser-bar" aria-hidden="true">
        <span className="project-cover__browser-controls"><i /><i /><i /></span>
        <span className="project-cover__browser-slot project-preview__address">{new URL(url).hostname}</span>
        <span className="project-cover__browser-spacer" />
      </div>
      <div className="project-cover__browser-screen project-preview__screen">
        {fallback}
        <iframe
          src={url}
          title={title}
          loading={eager ? "eager" : "lazy"}
          // Scripts for the page's own behaviour; no top navigation, popups or downloads out of the frame.
          sandbox={interactive ? "allow-scripts allow-same-origin allow-forms" : "allow-scripts allow-same-origin"}
          referrerPolicy="no-referrer"
          // A picture has no scrollbar of its own.
          scrolling={interactive ? undefined : "no"}
          tabIndex={interactive ? undefined : -1}
          aria-hidden={interactive ? undefined : true}
          className={interactive ? "project-preview__frame" : "project-preview__frame project-preview__frame--still"}
        />
      </div>
    </div>
  );
}
