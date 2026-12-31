# imsoniche

Frontend for [imsoniche.com](https://imsoniche.com): a visitor
inputs an artist and gets a scored list of tracks from that
artist's musical universe — `<artist> is so niche` — rendered on
the page. This repo is a thin client: it calls the list-mode
backend, which returns the scored song list — rank, tie, score,
and a Spotify URL per track — and the page renders that list.
The list is shareable via the system share sheet. imsoniche does
not create playlists and uses no Spotify dev API. The backend
lives in the `empathetic-wifi/playlist` repo and is designed but
not yet deployed — there is no live list-mode backend API today
(see "Backend" below).

## Stack

Vanilla HTML/CSS/JS. No framework, no build step, no npm
dependencies — the surface is three views (landing, loading,
result), a search box, and a track-unit mosaic, none of
which earn a toolchain. Files are served as-is:

| File         | What it is |
| ------------ | ---------- |
| `index.html` | All three views (landing, loading, result) in one page |
| `styles.css` | All styling, including the config-driven panel colours |
| `app.js`     | View state machine, picker, loading sequence, mosaic |
| `config.js`  | Runtime config: style kit, backend base URL, mock mode, recent picks |

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Mock mode ships off (`mock_mode: false` in `config.js`). The mock
data (`fixtures.js`, shaped exactly like the scored list the
list-mode backend returns) lives outside this repo, in private S3 at
`s3://seen-log-701179923503/imsoniche-dev/fixtures.js`. For the
mock demo, pull it beside `index.html` first:

```sh
aws s3 cp s3://seen-log-701179923503/imsoniche-dev/fixtures.js . --profile sam-aws-cli-kiro
```

Flip `mock_mode` to `true` and the full flow — search "olivia",
pick Olivia Dean, loading screen, result with track-unit mosaic —
runs on fixtures with no external calls. The deployed site ships
without `fixtures.js`: `index.html` loads it in mock mode only,
and live mode never requests it.

## Config reference (`config.js`)

### Style kit: `COLORS` + `THEME`

Panel colours are **config-driven**. `COLORS` is a frozen enum of the
style-kit colours (the iPod-silhouette campaign palette; the hexes
are tutorial approximations of the original palette, not
Apple-published values) and is the only place panel hex values live.
`THEME` maps each panel to a `COLORS` key:

| THEME key            | Panel |
| -------------------- | ----- |
| `landing_field`      | Landing view background |
| `loading_field`      | Loading view background |
| `result_field`       | Result view background |
| `hero_field`         | Band behind the result hero embed |
| `recent_picks_field` | Band behind the recent-picks embeds |
| `dropdown_accent`    | Picker dropdown highlight |
| `note_mark`          | Circled music-note mark by the wordmark |

At boot, `app.js` reads `THEME`, resolves each entry through
`COLORS`, and sets CSS custom properties (`--field-landing`,
`--field-loading`, `--field-result`, `--field-hero`, `--field-recent`,
`--accent-dropdown`, `--note-mark`) on `:root`. `styles.css` consumes
only those variables for panel backgrounds. **To re-skin a panel,
change one value in `THEME`** — no CSS or HTML change.

### Other config

| Key                        | Meaning |
| -------------------------- | ------- |
| `api_base_url`             | Base URL of the list-mode backend the frontend calls (backend in `empathetic-wifi/playlist`; designed but not yet deployed) |
| `mock_mode`                | `true` = fixtures, `false` = calls the list-mode backend |
| `recent_pick_playlist_ids` | Sam's four published 20-track `<artist> is so niche` playlists, rendered as landing embed cards |
| `recent_pick_titles`       | Card titles for the recent picks, same order |
| `log_ranks`                | Ranks sampled for the track-unit mosaic: `[1, 5, 10, 20, 40, 60, 80, 100]` for lists of 100+ tracks; smaller lists scale the same log spread into their range, so the mosaic always shows eight units |

## Loading indicator

The loading view's indicator is a swappable component (`#loader` in
`index.html`). It ships as the **12-spoke grey LCD gear**
(`loader--gear`): twelve spokes fading in sequence, the spinner from
iTunes' status area. Alternates, one class change away:

- `loader--barber` — indeterminate Aqua barber-pole bar (blue,
  diagonal stripes flowing; deliberately no fake percentage).
- `loader--determinate` — the same bar with a fill width driven by
  the `--progress` custom property (0–1) if real progress ever
  becomes available.

## How the list is built

The list is built server-side by the list-mode backend; the
frontend only sends the artist input and renders what the backend
returns. The backend returns a scored song list — rank, tie,
score, and a Spotify URL per track — and the page renders it as
the result view. The result view's track-unit mosaic samples
eight units from the ranked list: ranks 1/5/10/20/40/60/80/100 for
lists of 100+ tracks, the same log spread scaled into the list's
range for smaller ones. The list is shareable via the system
share sheet, and each track links to Spotify.

All of the following runs server-side in the backend:

- **Artist identity:** Wikidata and MusicBrainz, with candidate
  disambiguation — a search returns candidates and the right one
  is picked from them, never assumed to be the top hit.
- **Ties and discographies:** Discogs, MusicBrainz, and Wikidata
  supply the connections between artists and the discography data
  the universe is built from.
- **Track resolution:** the stats.fm public API supplies the
  tracks; where it has no Spotify ID for a track, the track's link
  is a Spotify search URL instead.
- **Popularity:** arithmetic, not judgment — taken from stats.fm
  first, then Deezer, degrading gracefully when a source has no
  figure for a track.
- **Scoring:** Jev (TypeSafe) scores the tracks. The Jev API key
  is held server-side only; it is never sent to the page.

## Getting the list as a playlist

imsoniche does not create playlists. Playlists on Sam's own
Spotify account are made through the Spotify connector — that is
the standing arrangement for actual playlists. The page's output
is the list itself, plus the per-track Spotify links.

## Backend

The list-mode backend lives in the `empathetic-wifi/playlist`
repo. It does the server-side work described in "How the list is
built" above — artist identity, ties and discographies, track
resolution, popularity arithmetic, and Jev scoring — and returns
the scored song list (rank, tie, score, and a Spotify URL per
track) that this frontend renders.

The list-mode backend is designed but not yet deployed: no live
list-mode backend API exists today. This frontend is a thin
client for that backend; it builds no list of its own.

## Design notes

- Skin: iPod silhouette campaign — flat saturated colour fields
  (config-driven, above), black dancer silhouettes with white
  earbud cord + white iPod, near-zero copy.
- Early-iTunes components (brushed-metal search bar, gel button,
  picker, LCD strips, sunken metal "explore another niche") keep the Lucida
  Grande treatment (`--font-a`); wordmark/subtitle/headings use the
  campaign's Helvetica poster type (`--font-b`).
- The result mosaic is a constellation of track units in the same
  mixed-up arrangement — ranking is data, never shown as numbers or
  order; unit size varies loosely with relevance. Each unit is artwork first — the full square cover inset
  in the iTunes CD disc (the `.disc` treatment from Sam's
  Early-2000s iTunes design-system Space, scaled to slot size) —
  then all text below it: the title in bold, the artist in regular
  weight with a Spotify icon link to the track.
- Spotify compliance (Developer Policy / Design Guidelines): artwork
  is always shown in its original form — square, 4px corner radius,
  never cropped, glossed or overlapped (the mosaic's disc frames
  the cover without covering any of it) — and Spotify metadata is
  always accompanied by the Spotify brand and a link back to the
  item on Spotify: full logo (black on the landing field, white on
  the result field; official assets in `assets/`, from Spotify's
  press/newsroom files) plus a per-item icon link in the picker and
  on each track unit. The artwork itself links to the track too.
