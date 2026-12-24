import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonPage } from "@/components/learn/lesson";
import { LESSONS } from "@/lib/lessons";

export const dynamicParams = false;
export const generateStaticParams = () => LESSONS.map((l) => ({ slug: l.slug }));

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: LESSONS.find((l) => l.slug === slug)?.title ?? "Lesson" };
}
export default async function Page({ params }: Props) {
  const { slug } = await params;
  if (!LESSONS.some((l) => l.slug === slug)) notFound();
  return <LessonPage slug={slug} />;
}
