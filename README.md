# imsoniche

Frontend for [imsoniche.com](https://imsoniche.com) — discover
new tracks from your favorite artist's favorite artists. A
visitor inputs an artist, picks from the candidates, and gets
a scored list of 20 tracks from that artist's musical
universe, each linking to Spotify and shareable as a text
blob via the system share sheet.

Backend:
[`empathetic-wifi/playlist`](https://github.com/empathetic-wifi/playlist),
live at the `api_base_url` in `config.js`. How the list is
built is documented there.

## Stack

Vanilla HTML/CSS/JS. No framework, no build step, no npm
dependencies — the surface is three views (landing, loading,
result), a search box, and a ranked track list, none of
which earn a toolchain. Files are served as-is:

| File          | What it is |
| ------------- | ---------- |
| `index.html`  | All three views (landing, loading, result) in one page |
| `styles.css`  | All styling, including the config-driven panel colors |
| `app.js`      | View state machine, picker, polling, list render, share |
| `config.js`   | Runtime config: style kit, backend base URL, mock mode, recent picks |
| `fixtures.js` | Mock-mode data, in the backend's payload shapes |

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Mock mode ships off (`mock_mode: false` in `config.js`). The mock
data (`fixtures.js`, in this repo) is shaped exactly like the
payloads the backend returns. Flip `mock_mode` to
`true` and the full flow — search "olivia", pick Olivia Dean,
loading screen with stage timings, result list — runs on
fixtures with no external calls. `index.html` loads `fixtures.js`
in mock mode only; live mode never requests it.

## Config reference (`config.js`)

### Style kit: `COLORS` + `THEME`

Panel colors are **config-driven**. `COLORS` is a frozen enum of the
style-kit colors (the iPod-silhouette campaign palette; the hexes
are tutorial approximations of the original palette, not
Apple-published values) and is the only place panel hex values live.
`THEME` maps each panel to a `COLORS` key:

| THEME key            | Panel |
| -------------------- | ----- |
| `landing_field`      | Landing view background |
| `loading_field`      | Loading view background |
| `result_field`       | Result view background |
| `recent_picks_field` | Band behind the recent-picks embeds |
| `dropdown_accent`    | Picker dropdown highlight |
| `note_mark`          | Circled music-note mark by the wordmark |

At boot, `app.js` reads `THEME`, resolves each entry through
`COLORS`, and sets CSS custom properties (`--field-landing`,
`--field-loading`, `--field-result`, `--field-recent`,
`--accent-dropdown`, `--note-mark`) on `:root`. `styles.css` consumes
only those variables for panel backgrounds. **To re-skin a panel,
change one value in `THEME`** — no CSS or HTML change.

### Other config

| Key                        | Meaning |
| -------------------------- | ------- |
| `api_base_url`             | Base URL of the live backend the frontend calls (backend in `empathetic-wifi/playlist`): the deployed stack's execute-api URL, deployed without the optional custom domain |
| `mock_mode`                | `true` = fixtures, `false` = calls the backend |
| `recent_pick_playlist_ids` | Sam's four published 20-track `<artist> is so niche` playlists, rendered as landing embed cards |
| `recent_pick_titles`       | Card titles for the recent picks, same order |

## Backend

[`empathetic-wifi/playlist`](https://github.com/empathetic-wifi/playlist).
`api_base_url` in `config.js` points at its deployed
execute-api URL (the stack was deployed without its optional
custom domain). This repo is a thin client: it sends the
picked artist and renders what the backend returns — the
ranked list, each track with its score breakdown and the tie
evidence that put it there, linking to Spotify.

### Backend contract

| Call | Response |
| ---- | -------- |
| `GET /search?q=<name>` | `{candidates: [{name, qid, mbid, spotify_id, description, born, died, type}]}` — the ID-verified leg; the picker renders name + description + life dates as soon as it lands |
| `GET /search/deezer?q=<name>` | `{candidates: [{name, deezer_id, nb_fan, nb_album}]}` — the discovery leg, fired in parallel; when it lands the picker re-renders merged (discovery order first; a same-name pair keeps the ID-verified row at the discovery position). A failed leg changes nothing |
| `POST /lists` with the picked `{qid, mbid, spotify_id, name}` — or a discovery pick `{name, deezer_id, nb_fan, nb_album}`, whose identity the backend resolves at build time | `202 {job_id}` |
| `GET /lists/{job_id}` | While building: `{status, stage, stage_timings, stage_stats, seed, warnings, log}`. When done, also `{pool_size, tracks: [{rank, title, artist, spotify_url, link_kind, ids, ties, scores}]}`. When failed: `{status: "failed", error}` |

The frontend polls `GET /lists/{job_id}` every 500 ms, flat.
The loading view shows the current stage, each finished
stage's elapsed seconds from `stage_timings`, and the last
five lines of the build's rolling `log`.

## Hosting

The site is served from a private S3 bucket through CloudFront
(the same bucket also serves playlist.empatheticwifi.com).
Deploying is a sync of these files to the bucket plus a
CloudFront invalidation; there is no build step to run first.

## Design notes

- Skin: iPod silhouette campaign — flat saturated color fields
  (config-driven, above), black dancer silhouettes with white
  earbud cord + white iPod, near-zero copy.
- Early-iTunes components (brushed-metal search bar, gel button,
  picker, LCD strips, sunken metal "explore another niche") keep the Lucida
  Grande treatment (`--font-a`); wordmark/subtitle/headings use the
  campaign's Helvetica poster type (`--font-b`).
- The result is a ranked list: rank, title, artist, score
  breakdown, and the tie evidence per track, in the campaign's
  type treatment on the result color field.
- Spotify compliance (Developer Policy / Design Guidelines):
  Spotify metadata is always accompanied by the Spotify brand and
  a link back to the item on Spotify: full logo (black on the
  landing field, white on the result field; official assets in
  `assets/`, from Spotify's press/newsroom files), a per-item
  icon link in the picker, and every track title in the list
  linking to the track on Spotify.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Samuel Stubbs and
Empathetic Wifi Holdings, LLC.

The license covers this site's code only. The Spotify logos and
icons in `assets/` are Spotify's brand assets, not covered by the
MIT license, and the imsoniche and Empathetic Wifi names are not
licensed as trademarks. Third-party services and data the site and
its backend rely on (including Wikidata, MusicBrainz, Deezer, and
stats.fm) remain subject to their own terms.
