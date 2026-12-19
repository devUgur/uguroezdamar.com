import { PostCard } from "@/src/features/blog";
import { getAllPosts } from "@/src/features/blog/queries";
import { PageIntro } from "@/src/components/public/PageIntro";
import type { Metadata } from "next";
import { PageTransition } from "@/src/components/public/PageTransition";

export const metadata: Metadata = { title: "Engineering articles", alternates: { canonical: "/blog", languages: { en: "/blog", de: "/de/blog" } } };

export default async function BlogPage() {
  const posts = await getAllPosts();

  return (
    <PageTransition>
      <div className="site-container py-16 md:py-24">
        <PageIntro section="Writing & notes" title="Engineering articles" description="Thoughts on full-stack architecture, distributed systems, type safety, and real-world production engineering." />

        {posts.length === 0 ? (
          <div className="mt-14 max-w-xl border-y border-border py-8 space-y-3 text-sm text-muted-foreground">
            <p className="font-serif text-2xl text-foreground">No articles published yet.</p>
          </div>
        ) : (
          <div className="post-list">
            {posts.map((post) => (
              <PostCard key={post.slug} post={post} />
            ))}
          </div>
        )}
      </div>
    </PageTransition>
  );
}
