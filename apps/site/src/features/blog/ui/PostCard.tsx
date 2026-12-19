import Link from "next/link";

import type { PostRecord } from "@/src/features/blog/types";
import { type Locale } from "@/src/features/navigation/copy";

/** An article as one row: date, title in the display face, summary. The title link covers the row. */
export function PostCard({ post, locale = "en" }: { post: PostRecord; locale?: Locale }) {
  const base = locale === "de" ? "/de" : "";
  return (
    <article className="post-row">
      <p className="post-row__date">{post.date ?? ""}</p>
      <div>
        <h2 className="post-row__title">
          <Link href={`${base}/blog/${post.slug}`} className="project-card__link">{post.title}</Link>
        </h2>
        {post.summary ? <p className="mt-3 max-w-2xl text-sm leading-7 text-muted-foreground md:text-base">{post.summary}</p> : null}
      </div>
      <span className="post-row__arrow" aria-hidden="true">↗</span>
    </article>
  );
}
