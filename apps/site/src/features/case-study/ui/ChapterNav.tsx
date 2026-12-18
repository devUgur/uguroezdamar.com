"use client";

import { useEffect, useState } from "react";

/**
 * The case study's chapters as links; the one being read is marked. Without JavaScript the links still jump,
 * only the mark is missing.
 */
export function ChapterNav({ chapters, label }: { chapters: Array<{ id: string; title: string }>; label: string }) {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const headings = chapters.map(({ id }) => document.getElementById(id)).filter((node): node is HTMLElement => node !== null);
    if (headings.length === 0) return;
    // A chapter counts as read once its heading has passed the upper third of the screen.
    const observer = new IntersectionObserver(
      () => {
        const line = window.innerHeight / 3;
        const passed = headings.filter((heading) => heading.getBoundingClientRect().top < line);
        setCurrent(passed.at(-1)?.id ?? null);
      },
      { rootMargin: "0px 0px -66% 0px", threshold: [0, 1] },
    );
    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [chapters]);

  return (
    <nav aria-label={label} className="case-chapters">
      <p className="page-eyebrow mb-3">{label}</p>
      <ol>
        {chapters.map((chapter, index) => (
          <li key={chapter.id}>
            <a href={`#${chapter.id}`} aria-current={current === chapter.id ? "location" : undefined} className="case-chapters__link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <span className="font-mono text-[0.65rem]">{String(index + 1).padStart(2, "0")}</span>
              <span>{chapter.title}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
