import type { Metadata } from "next";
import { savedTraits } from "@/lib/db";
import type { Trait } from "@/lib/traits";
import { Header } from "@/components/Header";
import { TraitBoard } from "@/components/TraitBoard";

export const metadata: Metadata = { title: "Traits" };

/* the app's own traits: editable wherever its database answers */
export default async function TraitsPage() {
  const list = await savedTraits().catch(() => null as Trait[] | null);
  return (
    <>
      <Header active="traits" />
      <TraitBoard initial={list} writable={list !== null} />
    </>
  );
}
