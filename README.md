# imsoniche

Frontend for [imsoniche.com](https://imsoniche.com): pick a favourite
artist, get a public Spotify playlist of that artist's universe —
`<artist> is so niche`. The backend lives in the separate
`empathetic-wifi/playlist` repo; this repo is only the web page.

## Stack

Vanilla HTML/CSS/JS. No framework, no build step, no npm
dependencies — the surface is two views plus a loading screen, a
search box, Spotify embed iframes, and a track-unit mosaic, none of
which earn a toolchain. Files are served as-is:

| File         | What it is |
| ------------ | ---------- |
| `index.html` | All three views (landing, loading, result) in one page |
| `styles.css` | All styling, including the config-driven panel colours |
| `app.js`     | View state machine, picker, loading sequence, mosaic |
| `config.js`  | Runtime config: style kit, API base, mock mode, fake-door content |
| `fixtures.js`| Mock data shaped exactly like the backend contracts |

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Mock mode is on by default (`mock_mode: true` in `config.js`), so the
full flow — search "olivia", pick Olivia Dean, loading screen, result
with track-unit mosaic — works with no backend.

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
| `api_base_url`             | Backend base URL (placeholder until the API is deployed) |
| `mock_mode`                | `true` = fixtures, `false` = live API |
| `recent_pick_playlist_ids` | The 4 fake-door recent-pick playlist IDs (placeholders) |
| `recent_pick_titles`       | Card titles for the recent picks, same order |
| `log_ranks`                | Ranks sampled for the track-unit mosaic: `[1, 5, 10, 20, 40, 60, 80, 100]` for builds of 100+ tracks; smaller builds scale the same log spread into their range, so the mosaic always shows eight units |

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

## API contracts (live mode)

The frontend codes against these backend endpoints:

```
GET  {api_base_url}/search?q=<query>
     -> { artists: [{ id, name, image_url, spotify_url,
                      followers, popularity, genres }] }

POST {api_base_url}/universes        { "artist_id": "<spotify id>" }
     -> accepted; build proceeds asynchronously

GET  {api_base_url}/universes/{artist_id}
     -> { status: "queued" | "building" | "scoring" | "done",
          stage_text?: string,
          result?: { playlist_id, playlist_url, track_count,
                     added_count,
                     tracks: [{ rank, id, title, artist, image_url,
                                 spotify_url }] } }
```

`spotify_url` is used for the per-item Spotify links (picker rows,
result track units). When it is absent the frontend falls back to
`https://open.spotify.com/artist/<id>` / `.../track/<id>` from the
item's `id`, so links work against older payloads too.

Spotify embeds use `https://open.spotify.com/embed/playlist/<id>`.

## Backend gaps (required before live mode)

1. **No status endpoint exists yet.** `GET /universes/{artist_id}`
   above is the contract the frontend polls; the backend currently
   has no way to report build progress or completion.
2. **The build result must include the ranked track list with cover
   art** (`tracks: [{ rank, title, artist, image_url }]`). The
   result view's track-unit mosaic samples eight units from that
   list — ranks 1/5/10/20/40/60/80/100 for builds of 100+ tracks,
   the same log spread scaled into the build's range for smaller
   ones; without it there is nothing to show but the embed.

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
  order. Each unit is artwork first — the full square cover inset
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
