import type { Metadata } from "next";
import { Header } from "@/components/Header";
import { DocketBoard } from "@/components/DocketBoard";

export const metadata: Metadata = { title: "Docket" };

export default async function DocketPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return (
    <>
      <Header active="dockets" />
      <DocketBoard docketKey={decodeURIComponent(key)} />
    </>
  );
}
