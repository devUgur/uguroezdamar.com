import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { compileMdx } from "@/src/content/mdx";
import { getProjectBySlug, getProjects } from "@/src/content/projects";
import { CaseStudy } from "@/src/features/case-study";

type Params = { params: Promise<{ slug: string }> };
export const dynamicParams = false;
export async function generateStaticParams() {
  const projects = await getProjects({ locale: "de" });
  return projects.length ? projects.map(({ slug }) => ({ slug })) : [{ slug: "__none__" }];
}
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const project = await getProjectBySlug((await params).slug, { locale: "de" });
  if (!project) return {};
  return {
    title: project.title, description: project.summary,
    alternates: { canonical: `/de/projects/${project.slug}`, languages: { en: `/projects/${project.slug}`, de: `/de/projects/${project.slug}` } },
    robots: project.draft ? { index: false, follow: false } : undefined,
    openGraph: { title: project.title, description: project.summary, images: project.cover ? [project.cover.src] : undefined },
    twitter: { card: "summary_large_image",  title: project.title, description: project.summary, images: project.cover ? [project.cover.src] : undefined  },
  };
}
export default async function GermanProjectDetail({ params }: Params) {
  const slug = (await params).slug;
  const projects = await getProjects({ locale: "de" });
  const index = projects.findIndex((project) => project.slug === slug);
  const project = projects[index];
  if (!project) return notFound();
  const next = projects.length > 1 ? projects[(index + 1) % projects.length] ?? null : null;
  return <CaseStudy project={project} body={await compileMdx(project.body)} next={next} locale="de" />;
}
