/** @type {import('next').NextConfig} */
export default {
  output: "standalone",
  /* the browser test builds into its own folder, so a `next dev` beside it is not overwritten */
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  /* ffmpeg-static names its binary by its own folder: kept out of the bundle,
     and the binary carried into the standalone build beside the route that runs it */
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: { "/api/waveform/[externalId]": ["./node_modules/ffmpeg-static/ffmpeg"] },
  reactStrictMode: true,
  /* skew protection: a tab holding the previous build does a full load
     instead of hanging on a payload the new server lacks */
  deploymentId: process.env.NEXT_DEPLOYMENT_ID || undefined,

  /* `'unsafe-eval'` only under `next dev`, whose refresh runtime needs it. */
  async headers() {
    const dev = process.env.NODE_ENV === "development";
    /* Read when the app is BUILT, not when it starts: `next build` writes
       these headers into its routes manifest. */
    const media = (process.env.SHOWDONE_MEDIA_ORIGIN || "").trim();
    const csp = [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      `media-src 'self'${media ? ` ${media}` : ""}`,
      "frame-src https://www.youtube-nocookie.com",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; ");
    return [{
      source: "/:path*",
      headers: [
        { key: "content-security-policy", value: csp },
        { key: "x-content-type-options", value: "nosniff" },
        /* YouTube refuses to play in a frame that sends no referrer at all */
        { key: "referrer-policy", value: "strict-origin-when-cross-origin" },
        { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
        { key: "x-robots-tag", value: "noindex, nofollow" },
      ],
    }];
  },
};
