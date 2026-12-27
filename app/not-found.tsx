import Link from "next/link";
import { Header } from "@/components/Header";

export default function NotFound() {
  return (
    <>
      <Header />
      <main className="head">
        <div className="head-text">
          <h1 className="title">Not in the library</h1>
          <p className="muted">This media, or this page, is not in this workspace.</p>
          <p><Link href="/">Back to the library</Link></p>
        </div>
      </main>
    </>
  );
}
