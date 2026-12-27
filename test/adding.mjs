import { parseLinks, suffixOf, titleOf, uploadId, closure, buildRequest, slugFor, colourFor, PALETTE, findsByTrait } from "../lib/adding.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const got = parseLinks(`https://media.example.org/watch?v=one
  https://media.example.org/watch?v=one
https://other.example.net/clip/2
ftp://files.example.org/a.mp4
not a link`);
check("each web address once, as given: which ones it can read is the service's to say",
  got.links, ["https://media.example.org/watch?v=one", "https://other.example.net/clip/2"]);
check("what is not a web address is refused here, each with its reason",
  got.refused.map((r) => [r.line, r.reason]), [
    ["ftp://files.example.org/a.mp4", "Not a web address"],
    ["not", "Not a link"], ["a", "Not a link"], ["link", "Not a link"],
  ]);
check("an empty paste is nothing", parseLinks("  \n "), { links: [], refused: [] });

check("video, audio and document files are taken by their extension, any case; nothing else is",
  [suffixOf("Session 288.MP4"), suffixOf("a.mkv"), suffixOf("ep.MP3"), suffixOf("call.m4a"), suffixOf("raw.flac"),
   suffixOf("Paper.PDF"), suffixOf("notes.txt"), suffixOf("readme.md"), suffixOf("sheet.docx"), suffixOf("noext")],
  ["mp4", "mkv", "mp3", "m4a", "flac", "pdf", "txt", "md", null, null]);
check("a file's title is its name without the extension", titleOf("Show #288 (raw).mov"), "Show #288 (raw)");
check("an upload's id is its name made safe, with a random tail",
  uploadId("Session #288 (raw).mov", "A1b2C3"), "session-288-raw-a1b2c3");
check("...within the service's id rules", /^[A-Za-z0-9_-]{1,64}$/.test(uploadId("x".repeat(200) + ".mp4", "ffffffffffff")), true);
check("...and never empty", uploadId("###.mp4", "abc"), "media-abc");

const catalogue = [
  { name: "transcription", implies: [], paid: false },
  { name: "diarization", implies: [], paid: false },
  { name: "keyframes", implies: [], paid: false },
  { name: "faces", implies: [], paid: false },
  { name: "face_vectors", implies: ["faces"], paid: false },
  { name: "moment_traits", implies: ["transcription", "diarization", "keyframes"], paid: true },
];
check("what the moment finder needs is included, and says it is needed by it",
  [...closure(["moment_traits"], catalogue)].sort(), [["diarization", "moment_traits"], ["keyframes", "moment_traits"], ["transcription", "moment_traits"]]);
check("nothing chosen needs nothing", [...closure([], catalogue)], []);
check("a chain is followed", [...closure(["face_vectors"], catalogue)], [["faces", "face_vectors"]]);

const D = { slug: "dramatic", name: "Dramatic conversation", short: "Dramatic", color: "#5AA9FF", definition: "Unhinged, and agreed with." };
check("the traits travel with the moment finder, the traits themselves: their words, not their look",
  buildRequest([3, 5], ["trait_findings"], [D]),
  { capabilities: ["trait_findings"], content_ids: [3, 5],
    params: { trait_findings: { traits: [{ slug: "dramatic", name: "Dramatic conversation", definition: "Unhinged, and agreed with." }] } } });
check("...and not without it", buildRequest([3], ["faces"], [D]), { capabilities: ["faces"], content_ids: [3] });
check("findings by trait are one capability, whatever the media, and carry the traits",
  buildRequest([3], ["trait_findings", "pages"], [D]).params,
  { trait_findings: { traits: [{ slug: "dramatic", name: "Dramatic conversation", definition: "Unhinged, and agreed with." }] } });
check("it finds by trait, and so needs traits ticked; nothing else does",
  [findsByTrait(["trait_findings"]), findsByTrait(["pages", "document_text"])], [true, false]);

check("a new trait's slug comes from its name", slugFor("Wry on screen!", []), "wry-on-screen");
check("...and never repeats one already declared", slugFor("Dramatic", ["dramatic", "dramatic-2"]), "dramatic-3");
check("a new trait takes the first colour not in use", colourFor(["#ff7a3d", "#5AA9FF"]), PALETTE[2]);

for (const f of FAILED) console.log(f);
console.log(`adding: ${PASS} passed, ${FAILED.length} failed`);
process.exit(FAILED.length ? 1 : 0);
