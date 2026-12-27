import type { Metadata } from "next";
import { Header } from "@/components/Header";
import { DocketList } from "@/components/DocketList";

export const metadata: Metadata = { title: "Dockets" };

export default function DocketsPage() {
  return (
    <>
      <Header active="dockets" />
      <DocketList />
    </>
  );
}
