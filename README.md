# imsoniche

Frontend for [imsoniche.com](https://imsoniche.com): pick a favourite
artist, get a scored list of tracks from that artist's musical
universe — `<artist> is so niche` — rendered on the page. The list
is shareable via the system share sheet, and each track links to
Spotify. imsoniche does not create playlists and uses no Spotify
dev API. This repo is the web page; there is no playlist backend
behind it (the `empathetic-wifi/playlist` repo is retired and not
deployed — see "Backend" below).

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
| `config.js`  | Runtime config: style kit, mock mode, recent picks |

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Mock mode ships off (`mock_mode: false` in `config.js`). The mock
data (`fixtures.js`, shaped exactly like the list the live
resolution produces) lives outside this repo, in private S3 at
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
| `mock_mode`                | `true` = fixtures, `false` = live resolution |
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

Picking an artist produces a scored list of tracks from that
artist's musical universe, rendered on the page as the result
view. The result view's track-unit mosaic samples eight units
from the ranked list: ranks 1/5/10/20/40/60/80/100 for lists of
100+ tracks, the same log spread scaled into the list's range for
smaller ones. The list is shareable via the system share sheet,
and each track links to Spotify.

- **Track resolution:** the stats.fm public API supplies Spotify
  track IDs; where it has no ID, the track links out via a Spotify
  search URL instead.
- **Artist identity:** Wikidata and MusicBrainz, with candidate
  disambiguation — a search returns candidates and the right one
  is picked from them, never assumed to be the top hit.
- **Ties and discographies:** Discogs, MusicBrainz, and Wikidata
  supply the connections between artists and the discography data
  the universe is built from.
- **Scoring:** Jev (TypeSafe) scores tracks on relevance to the
  seed artist and discovery value. Popularity is arithmetic, not
  judgment: it comes from Deezer through a pluggable provider.
- **Stateless resolution:** tracks and artists are identified by
  per-source IDs, and by ISRC where a source carries one. There
  is no internal crosswalk registry mapping identities between
  sources.

## Getting the list as a playlist

imsoniche does not create playlists. Playlists on Sam's own
Spotify account are made through the Spotify connector — that is
the standing arrangement for actual playlists. The page's output
is the list itself, plus the per-track Spotify links.

## Backend

There is no playlist backend. The `empathetic-wifi/playlist`
repo is retired and not deployed; it is kept as history and
reference for its scoring and graph code.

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
