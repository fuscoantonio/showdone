# Showdone

Showdone finds what matters in videos, sound files, documents and pictures, and
helps you keep it. Say what you are looking for in your own words: it points at
the places that carry it, each with a quote and a link to the exact second or
page. Read along with the transcript, see who is talking, search inside, save
what counts and put it in order.

It is a web app built on
[promythium](https://github.com/fuscoantonio/promythium), which does the
listening, the looking and the reading; Showdone keeps what you make of it.

![Reviewing a recording: the player, a timeline of what was found, the transcript and the findings](docs/review.jpg)

| | | |
|---|---|---|
| ![Bookmarks, with their quotes](docs/bookmarks.jpg) | ![A docket: clips in order, with notes](docs/docket.jpg) | ![Traits, in your own words](docs/traits.jpg) |

| A sound file | A document | A picture |
|---|---|---|
| ![A sound file: its waveform, shaded by who is talking, above the transcript](docs/audio.jpg) | ![A PDF, page by page, with a search inside it](docs/document.jpg) | ![A picture of a telegram, with its text read and searched](docs/image.jpg) |

The pictures are an example, made with an episode of the 1954 *Sherlock Holmes*
television series, which is in the public domain. The document and the telegram
were written for the example.

## What it takes

| | files | what you review |
|---|---|---|
| **Video** | a YouTube link, or mp4, mkv, webm, mov, m4v | the player, who is talking and when, the transcript |
| **Sound** | mp3, m4a, wav, flac, ogg, opus, aac | the waveform, who is talking and when, the transcript |
| **Documents** | pdf, txt, md | the pages and their text; a scanned page is read from its picture |
| **Pictures** | jpg, jpeg, png, webp | the picture and the text in it. What the picture shows is not described |

## What it does

| | |
|---|---|
| **Library** | everything in the workspace, in collections. Add a YouTube link or upload a file, choose what should be done with it, and see its cost before it runs |
| **Review a recording** | the player, a timeline of who is talking and when, the transcript following along, search inside the recording, and the waveform of a sound file |
| **Traits** | what you look for, in your own words ("awkward silence", "a promise with a date"). promythium proposes the moments that carry each one, with a quote and a reason; you keep or set aside |
| **Documents** | a PDF, a text file or a picture with its text read, page by page, searched and reviewed the same way |
| **Bookmarks** | the moments and passages you saved, searchable across everything |
| **Dockets** | a list of bookmarks in the order you want, with notes, copied into any document with their quotes and links |

## Run it

You need Node 24, a Postgres database and a running promythium service with a
workspace that holds something: its
[first video](https://github.com/fuscoantonio/promythium/blob/main/docs/first-video.md)
page gets you there on one machine.

Showdone plays a recording only from a private workspace that keeps its videos.
Set that up once, before adding any (`$TOKEN` is promythium's admin token, `demo`
the workspace):

```bash
API=http://localhost:8000
curl -X POST -H "X-Promythium-Token: $TOKEN" $API/api/workspaces/demo/private      # prints the read token
curl -X POST -H "X-Promythium-Token: $TOKEN" $API/api/workspaces/demo/write-key    # prints the write key
curl -X POST -H "X-Promythium-Token: $TOKEN" -H "content-type: application/json" \
  -d '{"keep": true}' $API/api/demo/admin/keep-video
```

Then put the two printed values in Showdone's settings:

```bash
git clone https://github.com/fuscoantonio/showdone.git && cd showdone
docker run -d --name showdone-db -p 127.0.0.1:5432:5432 -v showdone-db:/var/lib/postgresql/data \
  -e POSTGRES_USER=showdone -e POSTGRES_PASSWORD=showdone postgres:17-alpine
cp .env.example .env.local    # then fill it in
npm install
npm run build && npm start    # http://localhost:3000
```

## Configuration

All of these are read on the SERVER only. No credential reaches a browser:
`lib/api.ts` imports `server-only`, so the build fails if client code ever
imports it.

| variable | default | what it is |
|---|---|---|
| `SHOWDONE_API` | **required** | the promythium service's address, such as `https://promythium.example.org` |
| `SHOWDONE_WORKSPACE` | **required** | the workspace slug Showdone works in |
| `SHOWDONE_PASSWORD` | **required** | the shared password. Every page and route asks for it once; a session lasts 30 days, and changing it signs everyone out |
| `SHOWDONE_MEDIA_ORIGIN` | none | where recordings play from when promythium keeps them in object storage (the signed links' origin, such as `https://*.r2.cloudflarestorage.com`), allowed by the page's `media-src`. Not needed when promythium keeps them on its own disk: they play through Showdone. Read at **build** time: the headers are baked into the build, so set it for `npm run build` |
| `SHOWDONE_DATABASE_URL` | **required for bookmarks and dockets** | Showdone's own Postgres database, such as `postgresql://showdone:…@db:5432/showdone`. It holds your traits, bookmarks, dockets, the findings set aside and the recordings' waveforms. Showdone creates and upgrades its tables when it starts; several instances take turns |
| `SHOWDONE_WRITE_KEY` | none | the workspace's write key, for adding, editing and collections. Minted by the operator with `POST /api/workspaces/{slug}/write-key`. Without it Showdone is read-only |
| `APP_NAME` | none | the name people see, in the top bar and the tab titles. Without it the top bar shows only the mark and a tab only its page. The code holds no name of its own: `npm test` fails if one is written into it |
| `SHOWDONE_FFMPEG` | the one installed with the app | the ffmpeg that draws a recording's waveform from its sound (made once, kept in the database). `npm install` fetches one for the platform; set this to use another |
| `SHOWDONE_TOKEN` | none | the private workspace's read token, sent as `X-Promythium-Token`. Minted once by the operator with `POST /api/workspaces/{slug}/private` |

Everyone signs in with the one shared password. The workspace should be private
too: otherwise anyone who can reach the promythium service can read it without
Showdone.

## Keys

On a video's page, anywhere but a text field:

| key | does |
|---|---|
| Space, `k` | play or pause |
| `j`, `l` | back or forward 10 s |
| arrows | back or forward 5 s |
| `<`, `>` | the playing speed down or up |
| `[`, `]` | the previous or next moment |
| `/` | Find in the transcript |
| `m`, `f` | mute, full screen |

In Find, Enter goes to the first match and plays it, Enter again to the
next, Shift+Enter to the one before, Escape clears it.

## Tests

```bash
npm run typecheck && npm test && npm run build
```

`npm test` runs the suites under `test/` and the database checks, which need a Postgres they can create and drop a
schema in, named by `SHOWDONE_TEST_DATABASE_URL` (required). CI runs them
against a Postgres of its own, with the typecheck, the build and an npm audit, on
every pull request.

`npm run test:browser` drives Showdone's own video player in playwright's
Chromium, against Showdone built into its own folder
(`npm run build:test` first, into `.next-test`, so a `npm run dev` running
beside it is never overwritten) and a fake
API on 127.0.0.1 with a dummy token, and a schema of its own on the test
Postgres for bookmarks and dockets: nothing in `.env.local` is used. The
recording it plays is `test/fixtures/clip.webm`, made by
`node test/make-clip.mjs`. It needs a browser, so CI does not run it.
`PLAYWRIGHT_CHROMIUM` overrides the browser's path, and
`SHOWDONE_PLAYER_SHOT=path.png` saves a screenshot of the player playing.
`SHOWDONE_CHECKS=sound,layout` runs only those sections (`start`, `player`,
`sound`, `document`, `playback`, `layout`, `review`, `bookmarks`, `library`, `traits`): a
few seconds for most, where the whole run takes about three minutes. Each
section runs on its own, but only the whole run is the gate.

## Not built yet

- **Custom bookmarks**: a range drawn on the timeline, with a note of its own.
  The model takes them already.
- **Tracks**: previous and next walking any set of ranges (bookmarks,
  sections, a docket), not only moments.
- **Who did what**: there is one shared password, so a bookmark or docket does
  not say who made it.

## License

[Apache License 2.0](LICENSE). [Contributing](CONTRIBUTING.md) ·
[Security](SECURITY.md)
