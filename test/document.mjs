import { kindName, lengthLabel, narrowed, thumbOf } from "../lib/library.ts";
import { address, byPage, cite, clampPage, extentLabel, findAll, laneCells, momentsOnPassages, onPage, parseDocText, partCite, partOf, partRange,
         passageAt, passageCite, place, quoteParts, textParts, views } from "../lib/document.ts";
import { parseMomentTraits } from "../lib/moments.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

/* as the service answers, passages out of order and one that cannot be drawn */
const raw = {
  length: 47, model: "text layer", ocr_pages: [3],
  pages: [{ n: 1, start: 0, end: 33 }, { n: 2, start: 33, end: 33 }, { n: 3, start: 37, end: 47 }],
  passages: [
    { id: 3, start: 37, end: 47, page: 3, boxes: [[0.1, 0.2, 0.3, 0.25]], text: "Third page" },
    { id: 1, start: 0, end: 18, page: 1, boxes: [[0.1, 0.1, 0.4, 0.12], [0.1, 0.13, 0.3, 0.15], [0.5, 0.5, 0.4, 0.6]], text: "First line\ngoes on" },
    { id: 2, start: 20, end: 33, page: 1, boxes: [[-0.1, 0.2, 1.4, 0.22]], text: "A new passage" },
    { id: 9, start: 40, end: 30, page: 1, boxes: [], text: "ends before it starts" },
  ],
};
const doc = parseDocText(raw);
check("passages in reading order; one that ends before it starts is dropped",
  doc.passages.map((p) => p.id), [1, 2, 3]);
check("a box with no area is dropped, one past the page's edge held to it",
  [doc.passages[0].boxes.length, doc.passages[1].boxes[0]], [2, [0, 0.2, 1, 0.22]]);
check("an answer that is not a document's text is not drawn",
  [parseDocText(null), parseDocText({ passages: [] }), parseDocText({ length: 3, passages: "x" })], [null, null, null]);
check("a page's passages", onPage(doc, 1).map((p) => p.id), [1, 2]);
check("an empty page has none", onPage(doc, 2), []);
check("an offset belongs to its passage, or to the next one when it falls between",
  [passageAt(doc, 0)?.id, passageAt(doc, 17)?.id, passageAt(doc, 18)?.id, passageAt(doc, 35)?.id, passageAt(doc, 47)], [1, 1, 2, 3, null]);
check("grouped by page, a page with nothing absent",
  byPage(doc).map((g) => [g.page, g.passages.length]), [[1, 2], [3, 1]]);
const plain = parseDocText({ length: 9, model: "text", ocr_pages: [], pages: [], passages: [{ id: 1, start: 0, end: 9, page: null, boxes: [], text: "Some text" }] });
check("a text file's passages are one group with no page, cited by nothing",
  [byPage(plain).map((g) => g.page), cite(null), cite(4)], [[null], "", "p. 4"]);
check("a page number is held inside the document",
  [clampPage(0, 3), clampPage(9, 3), clampPage(2.4, 3), clampPage(Number.NaN, 3), clampPage(5, 0)], [1, 3, 2, 1, 1]);
check("the views are what the document has: pages once pictured, text once read",
  [views(3, true), views(3, false), views(0, true), views(0, false)], [["page", "text"], ["page"], ["text"], []]);
check("the address names a view the document has, a page in it and an offset",
  [place({}, ["page", "text"], 3), place({ view: "text", p: "9", at: "20" }, ["page", "text"], 3),
   place({ view: "page", at: "x" }, ["text"], 0)],
  [{ view: "page", page: 1, at: null }, { view: "text", page: 3, at: 20 }, { view: "text", page: 1, at: null }]);
check("and is written back the same way, the first view left unsaid",
  [address("page", 2, null, ["page", "text"]), address("text", 2, 20, ["page", "text"]), address("text", 1, 5, ["text"])],
  ["?p=2", "?view=text&at=20", "?at=5"]);
check("a document's length as a person reads it",
  [extentLabel(12, 30123), extentLabel(1, null), extentLabel(0, 9)], ["12 pages · 30,123 characters", "1 page", "9 characters"]);

check("the library names a document by what it is, and measures it in characters, not time",
  [kindName("pages"), kindName("text"), lengthLabel("pages", 30123), lengthLabel("text", null), lengthLabel("video", 125)],
  ["Document", "Text", "30,123 characters", "length unknown", "2:05"]);
check("a document's card shows its first page; a media with a cover, its cover; anything else, nothing",
  [thumbOf({ external_id: "d 1", kind: "pages" }), thumbOf({ external_id: "v", kind: "video", cover: "https://x/c.jpg" }),
   thumbOf({ external_id: "t", kind: "text" })],
  ["/api/page/d%201/1", "/api/cover/v", null]);
check("a picture is an Image, shown by its own page, measured by the text found in it, and by nothing before",
  [kindName("image"), thumbOf({ external_id: "p 1", kind: "image" }), lengthLabel("image", 1234), lengthLabel("image", null)],
  ["Image", "/api/page/p%201/1", "1,234 characters of text", ""]);
const row = (id, kind, extent) => ({ id, external_id: `m${id}`, title: `m${id}`, kind, extent, state: "processed" });
check("longest first puts what plays before documents: seconds and characters do not compare",
  narrowed([row(1, "pages", 90000), row(2, "video", 3600), row(3, "text", 500), row(4, "audio", 7200)], { sort: "length" }).map((m) => m.id),
  [4, 2, 1, 3]);

const served = parseMomentTraits({ status: "ready", traits: ["bold", "odd"], moments: [
  { ref: "d@20", trait: "bold", start: 20, end: 33, heat: 4, page: 1, why: "w", quote: "q" },
  { ref: "d@37", trait: "bold", start: 37, end: 47, heat: 3, page: 3, why: "w", quote: "q" },
  { ref: "d@20", trait: "odd", start: 20, end: 33, heat: 5, page: 1, why: "w", quote: "q" },
  { ref: "d@0", trait: "odd", start: 0, end: 18, heat: 3, page: 0.5, why: "w", quote: "q" }] });
check("a document's moment keeps its page; a page that is not one is none",
  served.moments.map((m) => m.page), [1, 3, 1, null]);
check("a lane per trait, a cell per page, as hot as the hottest moment there",
  laneCells(served.moments, ["bold", "odd"], 3, 47), { bold: [4, 0, 3], odd: [5, 0, 0] });
check("a text file's moments, with no page, are placed by their characters along the text",
  laneCells([{ trait: "t", heat: 3, start: 0 }, { trait: "t", heat: 5, start: 99 }], ["t"], 4, 100), { t: [3, 0, 0, 5] });
{
  const t = parseDocText({ length: 46, passages: [{ id: 1, start: 0, end: 10, text: "Alpha one." }, { id: 2, start: 12, end: 22, text: "Bravo two." },
    { id: 3, start: 24, end: 34, text: "Charlie 3!" }, { id: 4, start: 36, end: 46, text: "Delta four" }] });
  const long = parseDocText({ length: 900, passages: Array.from({ length: 30 }, (_, i) => ({ id: i, start: i * 30, end: i * 30 + 28, text: "x".repeat(28) })) });
  const one = parseDocText({ length: 100, passages: [{ id: 1, start: 0, end: 100, text: "y".repeat(100) }] });
  check("a text with no pages: a part a passage when it has few, at most twenty, one when nothing is read",
    [textParts(t), textParts(long), textParts(null)], [4, 20, 1]);
  check("a part is an equal share of the characters, every offset in exactly one",
    [partOf(0, 46, 4), partOf(11, 46, 4), partOf(12, 46, 4), partOf(45, 46, 4), partOf(46, 46, 4), partRange(0, 46, 4), partRange(3, 46, 4)],
    [0, 0, 1, 3, 3, [0, 12], [35, 46]]);
  check("a part is cited by the passages starting in it, or the one long passage it sits inside",
    [partCite(t, 2, 4), partCite(long, 0, 20), partCite(one, 3, 4)], ["\u00b6 3", "\u00b6 1\u20132", "\u00b6 1"]);
}
check("the findings in each passage, hottest first",
  [...momentsOnPassages(served.moments).entries()].map(([k, v]) => [k, v.map((m) => m.trait)]),
  [[20, ["odd", "bold"]], [37, ["bold"]], [0, ["odd"]]]);
const precise = parseMomentTraits({ status: "ready", moments: [
  { ref: "d@26", trait: "bold", start: 26, end: 33, passage_start: 20, heat: 4, page: 1, cite: "p. 1", why: "w", quote: "passage" },
  { ref: "d@3", trait: "odd", start: 3, end: 9, passage_start: 0, heat: 3, cite: "\u00b6 1", why: "w", quote: "rst li" }] });
check("a finding is its quote; it is kept with the passage it is in, and says where it is",
  [[...momentsOnPassages(precise.moments).keys()], precise.moments.map((m) => m.cite)], [[20, 0], ["p. 1", "\u00b6 1"]]);
check("a passage is cut around the quotes in it, for marking them",
  quoteParts({ start: 20, text: "A new passage" }, precise.moments.filter((m) => m.passage_start === 20)).map(([t, m]) => [t, m?.trait ?? null]),
  [["A new ", null], ["passage", "bold"]]);
check("a quote outside its passage, or over one already cut, is not cut",
  quoteParts({ start: 0, text: "abcdef" }, [{ start: 1, end: 3 }, { start: 2, end: 5 }, { start: 4, end: 99 }]).map(([t, m]) => [t, !!m]),
  [["a", false], ["bc", true], ["def", false]]);

/* find inside a document */
const findIn = parseDocText({ length: 60, model: "m", ocr_pages: [], pages: [], passages: [
  { id: 1, start: 0, end: 27, page: 2, boxes: [], text: "It\u2019s the  Word,\nthe word." },
  { id: 2, start: 30, end: 46, page: 3, boxes: [], text: "no match in here" }] });
check("found case, curly quotes and runs of whitespace aside, each as offsets into the document, with its passage and page",
  findAll(findIn, "WORD").map((h) => [h.start, h.end, findIn.passages[0].text.slice(h.start, h.end), h.passage, h.page]),
  [[10, 14, "Word", 0, 2], [20, 24, "word", 0, 2]]);
check("a phrase found across a line break and doubled spaces, and a curly apostrophe matched by a straight one",
  findAll(findIn, "it's the word").map((h) => findIn.passages[0].text.slice(h.start, h.end)), ["It\u2019s the  Word"]);
check("one letter, or nothing, finds nothing; a missing word nothing either",
  [findAll(findIn, "w").length, findAll(findIn, "  ").length, findAll(findIn, "absent").length], [0, 0, 0]);
check("a passage is cited by its page, or in a text file by its number",
  [passageCite(findIn, findIn.passages[1]), passageCite(plain, plain.passages[0])], ["p. 3", "\u00b6 1"]);

console.log(FAILED.join("\n"));
console.log(`document: ${PASS} passed, ${FAILED.length} failed`);
process.exit(FAILED.length ? 1 : 0);
