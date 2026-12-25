import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Briefing } from "@/components/missions/briefing";
import { missionById, MISSIONS } from "@/lib/missions";

type Props = { params: Promise<{ id: string }> };
export const generateStaticParams = () => MISSIONS.map((m) => ({ id: m.id }));
export const dynamicParams = false;
export const generateMetadata = async ({ params }: Props): Promise<Metadata> => ({ title: missionById((await params).id)?.name ?? "Mission" });

export default async function Page({ params }: Props) {
  const { id } = await params;
  if (!missionById(id)) notFound();
  return <Briefing id={id} />;
}
