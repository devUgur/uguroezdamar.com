import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { compileMdx } from "@/src/content/mdx";
import { getProjectBySlug, getProjects } from "@/src/content/projects";
import { CaseStudy } from "@/src/features/case-study";

type Params = { params: Promise<{ slug: string }> };

// Every case study is a file in the repository: all pages are known at build time.
export const dynamicParams = false;

export async function generateStaticParams() {
  const projects = await getProjects();
  // Next.js rejects an empty list together with `dynamicParams = false`.
  return projects.length > 0 ? projects.map(({ slug }) => ({ slug })) : [{ slug: "__none__" }];
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const slug = (await params).slug;
  const [project, germanProject] = await Promise.all([
    getProjectBySlug(slug),
    getProjectBySlug(slug, { locale: "de" }),
  ]);
  if (!project) return {};
  return {
    title: project.title,
    description: project.summary,
    alternates: { canonical: `/projects/${project.slug}`, languages: { en: `/projects/${project.slug}`, ...(germanProject ? { de: `/de/projects/${project.slug}` } : {}) } },
    // Drafts may appear in protected previews, but never belong in search indexes.
    robots: project.draft ? { index: false, follow: false } : undefined,
    openGraph: { title: project.title, description: project.summary, images: project.cover ? [project.cover.src] : undefined },
    twitter: { card: "summary_large_image",  title: project.title, description: project.summary, images: project.cover ? [project.cover.src] : undefined  },
  };
}

export default async function ProjectDetailPage({ params }: Params) {
  const slug = (await params).slug;
  const projects = await getProjects();
  const index = projects.findIndex((project) => project.slug === slug);
  const project = projects[index];
  if (!project) return notFound();
  // The ending leads on to the next project in the list, and from the last one back to the first.
  const next = projects.length > 1 ? projects[(index + 1) % projects.length] ?? null : null;
  return <CaseStudy project={project} body={await compileMdx(project.body)} next={next} />;
}
