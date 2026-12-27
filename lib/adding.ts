export type Refusal = { line: string; reason: string };

/* Each web address once; which of them the service can read is its to say. */
export function parseLinks(text: string): { links: string[]; refused: Refusal[] } {
  const links: string[] = [];
  const refused: Refusal[] = [];
  for (const raw of text.split(/\s+/)) {
    const line = raw.trim();
    if (!line) continue;
    let url: URL;
    try {
      url = new URL(line);
    } catch {
      refused.push({ line, reason: "Not a link" });
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      refused.push({ line, reason: "Not a web address" });
      continue;
    }
    if (!links.includes(url.href)) links.push(url.href);
  }
  return { links, refused };
}

/* a document is read, not played */
export const DOCUMENT_SUFFIXES = ["pdf", "txt", "md"];
/* a picture is read as a document of one page */
export const IMAGE_SUFFIXES = ["jpg", "jpeg", "png", "webp"];
export const UPLOAD_SUFFIXES = ["mp4", "mkv", "webm", "mov", "m4v", "m4a", "mp3", "opus", "flac", "ogg", "wav", "aac", ...DOCUMENT_SUFFIXES, ...IMAGE_SUFFIXES];

export function suffixOf(name: string): string | null {
  const m = /\.([A-Za-z0-9]{1,5})$/.exec(name);
  const s = m ? m[1].toLowerCase() : "";
  return UPLOAD_SUFFIXES.includes(s) ? s : null;
}

export function titleOf(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, "").trim() || name;
}

/* a random tail, so two files of the same name do not collide */
export function uploadId(name: string, tail: string): string {
  const base = titleOf(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return `${base || "media"}-${tail.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8)}`;
}

export type Capability = { name: string; implies: string[]; paid: boolean };

export const LABELS: Record<string, string> = {
  transcription: "Transcript",
  diarization: "Who is speaking",
  keyframes: "Frames",
  faces: "Faces",
  face_vectors: "Face matching",
  text_vectors: "Search by meaning",
  frame_vectors: "Search by picture",
  ocr: "Text on screen",
  readings: "Section readings",
  section_activities: "What happens in each section",
  content_summaries: "Summary",
  trait_findings: "Findings by trait",
  analysis: "Analysis",
  document_text: "Text of a document",
  pages: "Pictures of a document's pages",
};

/* Each runs only over what it can read: a request skips a media a capability
   cannot run over, so a document's two are asked for along with the moments. */
export const DEFAULT_CAPABILITIES = ["trait_findings", "document_text", "pages"];

/* what finds things by trait: one capability, whatever the media */
export const TRAIT_CAPABILITIES = ["trait_findings"];
export const findsByTrait = (chosen: string[]) => chosen.some((c) => TRAIT_CAPABILITIES.includes(c));

/* What a person reads for each media state. */
export const STATE_LABEL: Record<string, string> = {
  reading: "Reading link", failed: "Failed", unprocessed: "Not processed",
  processing: "Processing", processed: "Processed",
};

/* needed capability -> the chosen one that needs it */
export function closure(chosen: string[], catalogue: Capability[]): Map<string, string> {
  const by = new Map(catalogue.map((c) => [c.name, c]));
  const neededBy = new Map<string, string>();
  for (const root of chosen) {
    const stack = [...(by.get(root)?.implies ?? [])];
    while (stack.length) {
      const name = stack.pop()!;
      if (name === root || neededBy.has(name)) continue;
      neededBy.set(name, root);
      stack.push(...(by.get(name)?.implies ?? []));
    }
  }
  return neededBy;
}

/* Traits always explicit, and the traits themselves: the
   archive keeps no list, so a request carries the words each is judged by. */
export function buildRequest(contentIds: number[], chosen: string[], traits: { slug: string; name: string; definition: string }[],
                             rerun: string[] = []) {
  const body: { capabilities: string[]; content_ids: number[]; params?: Record<string, unknown> } = {
    capabilities: [...chosen], content_ids: [...contentIds],
  };
  const params: Record<string, unknown> = {};
  for (const cap of TRAIT_CAPABILITIES) {
    if (chosen.includes(cap)) params[cap] = { traits: traits.map(({ slug, name, definition }) => ({ slug, name, definition })) };
  }
  if (rerun.length) params.rerun = [...rerun];
  if (Object.keys(params).length) body.params = params;
  return body;
}

export function slugFor(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 34) || "trait";
  let slug = base, n = 2;
  while (taken.includes(slug)) slug = `${base}-${n++}`;
  return slug;
}

export const PALETTE = ["#FF7A3D", "#5AA9FF", "#EBCB62", "#8BD17C", "#C792EA", "#F07178", "#89DDFF", "#F78C6C"];

export function colourFor(taken: string[]): string {
  return PALETTE.find((c) => !taken.map((t) => t.toUpperCase()).includes(c.toUpperCase())) ?? PALETTE[taken.length % PALETTE.length];
}
