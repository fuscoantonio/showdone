# Contributing

Open an issue before a large change: what you need, and why it belongs here.

- **Any subject, any use.** Nothing about one library or one deployment goes in
  the code. A missing required setting is an error that names it.
- **What the models find comes from
  [promythium](https://github.com/fuscoantonio/promythium).** Showdone asks its
  API and keeps only what you make of it: traits, bookmarks, dockets.
- **No credential reaches a browser.** The API client and the database are read
  on the server only, and the build fails if a page imports them.
- **The product's name is not in the code**: it comes from `APP_NAME`, and a
  test fails if it is written anywhere.
- A schema change is a new file in `db/migrations`. A shipped one is never edited.
- What a person reads says what failed, never which service or database did.
- `npm run typecheck && npm test && npm run build` before a pull request
  ([what they need](README.md#tests)). See a new check fail against the bug it
  describes before you trust it.
- A pull request is squashed into one commit, `(#n) section: description`,
  where `n` is its issue.

This repository starts in December 2026. Until then the code lived in one that is
not public, and an issue number in a comment refers to it.
