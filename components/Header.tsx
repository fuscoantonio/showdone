import Link from "next/link";
import { APP_NAME } from "@/lib/name";
import { Mark } from "./Icons";

export type Section = "library" | "bookmarks" | "dockets" | "traits";

export function Header({ active }: { active?: Section }) {
  const tab = (s: Section) => (active === s ? "page" : undefined);
  return (
    <header className="top">
      <Link href="/" className="brand" aria-label={APP_NAME ? undefined : "Library"}>
        <span className="brand-mark"><Mark /></span>
        {APP_NAME}
      </Link>
      <nav className="tabs" aria-label="Sections">
        <Link href="/" aria-current={tab("library")}>Library</Link>
        <Link href="/bookmarks" aria-current={tab("bookmarks")}>Bookmarks</Link>
        <Link href="/dockets" aria-current={tab("dockets")}>Dockets</Link>
        <Link href="/traits" aria-current={tab("traits")}>Traits</Link>
      </nav>
      <form method="post" action="/api/logout" className="signout">
        <button type="submit" className="btn-text">Sign out</button>
      </form>
    </header>
  );
}
