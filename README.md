# imsoniche

> **Branch note:** this branch is an operator/batch tool
> (`tools/build_list.py`) plus list-UI experiments. The product
> architecture is the list-mode backend described in the
> `empathetic-wifi/playlist` repo.

[imsoniche.com](https://imsoniche.com): pick a favourite artist, get a
scored list of that artist's universe — `<artist> is so niche` —
rendered on the page and shareable as text. **List mode: the app
creates no Spotify playlist and runs no backend.** The
build runs entirely in the page against public, keyless sources,
plus an offline batch tool (`tools/build_list.py`) that runs the
same pipeline with real Jev scoring.

## Stack

Vanilla HTML/CSS/JS. No framework, no build step, no npm
dependencies — the surface is three views (landing, loading,
result), a search box, and a ranked track list, none of which earn
a toolchain. Files are served as-is:

| File         | What it is |
| ------------ | ---------- |
| `index.html` | All three views (landing, loading, result) in one page |
| `styles.css` | All styling, including the config-driven panel colours |
| `app.js`     | View state machine, picker, and the whole list-mode build pipeline |
| `config.js`  | Runtime config: style kit, sources, scoring, list size |
| `tools/build_list.py` | The same pipeline as a batch job (real Jev scoring); writes `artefacts/` |
| `artefacts/` | Worked examples: scored lists built by the tool from the live public APIs |

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Search an artist, pick the right candidate from the list (see
"Identity" below), and the build runs in the loading view. There is
no mock mode and no backend to point at.

## How list mode works

1. **Identity — candidates, never top-1.** The picker queries the
   Wikidata API and shows *every* candidate with its description
   and life dates. Same-name collisions are the normal case — the
   modern Steve Lacy was Wikidata candidate #3, behind a deceased
   jazz saxophonist (1934–2004) who also carries a Spotify artist
   ID — so the row the user clicks is the resolution. At build time
   the pick is cross-checked against MusicBrainz: the seed's MBID
   is the candidate whose url-rels carry the Spotify artist ID from
   the Wikidata pick (P1902), not the MusicBrainz search top-1.
   Identity is **stateless**: records carry per-source IDs only
   (Wikidata QID, MusicBrainz MBID, stats.fm ID, Spotify ID, ISRC
   where a source supplies one). There is no internal-ID crosswalk
   registry and no search cache.
2. **Ties — MusicBrainz relationships.** Artist relations
   (band membership → bandmates, collaborations) and the seed's
   recording/work relationships (production, writing, performance,
   technical credits; samples, covers, remixes) produce tie facts:
   one fact per person, roles and link types
   kept, provenance as text. MusicBrainz etiquette is ~1 req/s and
   the service is slow/throttled from some networks, so this runs
   only in the loading (background) phase — never per keystroke.
   Discogs remains a documented source for liner-note credits in
   the batch tool's design notes; its API needs a token, so the
   shipped flow does not call it.
3. **Tracks — stats.fm.** Each tied artist's top tracks come from
   the stats.fm public API (no key). Tracks carry
   `externalIds.spotify`, which becomes the track's
   `https://open.spotify.com/track/<id>` URL. A track no source
   resolves to an ID falls back to a Spotify search URL
   (`https://open.spotify.com/search/<query>`), and the artefact /
   row records which kind of link it got. (Measured Dec 2026:
   stats.fm resolved 85–96% of tracks to Spotify IDs across artist
   strata.)
4. **Popularity — arithmetic, pluggable source.** Track popularity,
   artist popularity and follower count combine into a novelty
   penalty in [0, 0.7] with weights (0.5 / 0.3 / 0.2,
   followers saturating at log10 ref 7.0). Each field resolves
   through a provider chain — stats.fm (which carries Spotify's
   own popularity/follower numbers) then Deezer (rank normalised
   0–100, `nb_fan` with its own 6.5 log10 reference). Deezer has
   returned HTTP 403 from some networks: an unreachable provider is
   skipped, a missing field is neutral, and the build never
   hard-depends on any single popularity source.
5. **Scoring — Jev (TypeSafe System One).**
   Per candidate track, one state (seed, track, tie facts,
   independent-tie count, guidelines) and three Noul questions —
   `related`, `new`, `is_significant` — batched 25 tracks per call
   with per-track fallback. `final = (0.6·related + 0.4·new) ·
   (1 − penalty)`, and the popularity penalty is waived when
   `is_significant ≥ 0.7`. Selection keeps the mix
   constraints (per-artist cap 10%, floors for writing / production
   / sample / cover ties).
6. **The list.** The result view renders the ranked list: cover art
   (original form, square, 4px radius), title, artist, the tie that
   earned the place, the score, and the Spotify link. **Share**
   uses the system share sheet (`navigator.share`) with the full
   list as text — every track with its Spotify URL — and falls back
   to copying that text to the clipboard.

### The one server-shaped gap: Jev in the browser

Jev scoring needs the operator's TypeSafe API key, and a key must
never ship in a static page. So:

- `tools/build_list.py` scores for real, offline, through the
  operator's registered Jev credential (the Muse TypeSafe
  connector helper). The artefacts in `artefacts/` are its output.
- The browser flow scores only when `config.js` `jev.proxy_url`
  points at a minimal key-holding proxy that accepts the System One
  request shape (`{model, state, questions}`) and forwards it to
  `https://api.typesafe.ai/v1/systemone`. **No such proxy is
  deployed with this repo.** With `proxy_url` empty (the shipped
  default), builds still complete: tracks are ranked by a
  tie-strength fallback through the same popularity penalty, and
  the result LCD and rows label the list **unscored** — a fallback
  ranking is never presented as a Jev score.

No other step needs a proxy: Wikidata (with `origin=*`),
MusicBrainz and stats.fm all answer with
`Access-Control-Allow-Origin: *`, verified Dec 31, 2026.

### Batch tool

```sh
python3 tools/build_list.py "Steve Lacy" \
    --jev-helper ~/workspace/custom-connectors/custom.typesafe/bin/jev.py \
    --out artefacts/
```

Writes `<artist>-list.json` (resolution candidates from both
sources with the disambiguation rationale, tied artists considered,
the scored selected tracks with per-source IDs and link kinds) and
a rendered `<artist>-list.html`. The tool is deliberately patient
with MusicBrainz (1 req/s, long 503 backoff) — it is a background
job, measured in minutes.

## Config reference (`config.js`)

### Style kit: `COLORS` + `THEME`

Panel colours are **config-driven**. `COLORS` is a frozen enum of
the style-kit colours (the iPod-silhouette campaign palette; the
hexes are tutorial approximations of the original palette, not
Apple-published values) and is the only place panel hex values
live. `THEME` maps each panel to a `COLORS` key:

| THEME key            | Panel |
| -------------------- | ----- |
| `landing_field`      | Landing view background |
| `loading_field`      | Loading view background |
| `result_field`       | Result view background |
| `list_field`         | Band behind the result track list |
| `dropdown_accent`    | Picker dropdown highlight |
| `note_mark`          | Circled music-note mark by the wordmark |

At boot, `app.js` reads `THEME`, resolves each entry through
`COLORS`, and sets CSS custom properties (`--field-landing`,
`--field-loading`, `--field-result`, `--field-list`,
`--accent-dropdown`, `--note-mark`) on `:root`. `styles.css`
consumes only those variables for panel backgrounds. **To re-skin
a panel, change one value in `THEME`** — no CSS or HTML change.

### Other config

| Key | Meaning |
| --- | ------- |
| `list_size` | Tracks in the delivered list (20) |
| `candidate_artists_cap` / `tracks_per_artist` | Pool shape: tied artists considered, stats.fm top tracks per artist |
| `seed_recordings_limit` | MusicBrainz seed recordings scanned for ties |
| `wikidata_api` / `musicbrainz_api` / `statsfm_api` / `deezer_api` | Public source bases (no keys) |
| `popularity` | Provider chain + penalty weights (see above) |
| `jev` | Pinned model (`jev-1.16.0`), batch size, `proxy_url` (empty = unscored browser builds) |
| `scoring` / `significance` | Jev weights (0.6 / 0.4) and the penalty-waiver threshold (0.7) |
| `selection` | Per-artist cap and per-credit-type floors |

## Loading indicator

The loading view's indicator is a swappable component (`#loader` in
`index.html`). It ships as the **12-spoke grey LCD gear**
(`loader--gear`): twelve spokes fading in sequence, the spinner
from iTunes' status area. Alternates, one class change away:

- `loader--barber` — indeterminate Aqua barber-pole bar (blue,
  diagonal stripes flowing; deliberately no fake percentage).
- `loader--determinate` — the same bar with a fill width driven by
  the `--progress` custom property (0–1) if real progress ever
  becomes available.

## Design notes

- Skin: iPod silhouette campaign — flat saturated colour fields
  (config-driven, above), black dancer silhouettes with white
  earbud cord + white iPod, near-zero copy.
- Early-iTunes components (brushed-metal search bar, gel button,
  picker, LCD strips, sunken metal buttons) keep the Lucida Grande
  treatment (`--font-a`); wordmark/subtitle/headings use the
  campaign's Helvetica poster type (`--font-b`).
- The result is a list, not a mosaic: rank is the point of a scored
  list, so rows are in rank order, numbered, with the score and
  the tie shown on every row.
- Spotify compliance (Developer Policy / Design Guidelines): this
  app uses no Spotify API and no Spotify account data — only
  public links to Spotify built from IDs other public sources
  supply. Artwork is always shown in its original form — square,
  4px corner radius, never cropped, glossed or overlapped — and
  Spotify metadata is always accompanied by the Spotify brand and
  a link back to the item on Spotify: full logo (black on the
  landing field, white on the result field; official assets in
  `assets/`, from Spotify's press/newsroom files) plus a per-item
  icon link in the picker and on each track row. The artwork
  itself links to the track too.
