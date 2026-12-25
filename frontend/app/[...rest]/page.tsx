import { notFound } from "next/navigation";

/** Every unknown address. Built per request, so that the menu in the page fits the address; the prebuilt 404 page cannot know it. */
export default async function Page({ params }: { params: Promise<{ rest: string[] }> }) {
  await params;
  notFound();
}
