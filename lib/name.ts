/* The name a person sees, from configuration; none is built in. Read
   when a page is drawn: every page is drawn on request. */
export const APP_NAME = (process.env.APP_NAME ?? "").trim();
