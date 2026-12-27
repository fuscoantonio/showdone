import type { Metadata } from "next";
import { Header } from "@/components/Header";
import { BookmarksBoard } from "@/components/BookmarksBoard";

export const metadata: Metadata = { title: "Bookmarks" };

/* the browser reads the bookmarks from the database, so the server draws only the frame */
export default function BookmarksPage() {
  return (
    <>
      <Header active="bookmarks" />
      <BookmarksBoard />
    </>
  );
}
