/* A write from another site is refused: while the app runs, any page the
   browser opens could otherwise POST to it (a text/plain body needs no
   preflight), adding media or starting paid processing in the team's name. */
export function sameSite(method: string, headers: Headers, host: string | null): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "same-origin" || fetchSite === "none";
  const origin = headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
