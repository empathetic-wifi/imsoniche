// imsoniche — runtime configuration.
// Edit this file to change the list size, the data sources, the
// scoring weights, or to re-skin the panels. No build step: the
// values below are read directly by app.js at load time.
//
// LIST MODE: the app creates no Spotify playlist and talks to no
// imsoniche backend. Everything below points at public, keyless
// sources (see README, "How list mode works"). There is no Spotify
// developer API anywhere in this app: no client credentials, no
// OAuth, no api.spotify.com calls. Spotify appears only as
// open.spotify.com links built from IDs the public sources supply.

// ---------------------------------------------------------------------------
// Style-kit colours.
//
// This enum is the ONLY place hex values for panel colour fields live.
// styles.css never hardcodes a panel colour: app.js reads THEME (below)
// at boot and sets CSS custom properties (--field-*) that the CSS
// consumes. The campaign hexes are tutorial approximations of the
// original iPod silhouette palette, not Apple-published values.
// ---------------------------------------------------------------------------
const COLORS = Object.freeze({
  LIME:   "#9FCC39",
  PINK:   "#EB5297",
  BLUE:   "#1379F9",
  ORANGE: "#F59110",
  PURPLE: "#9369BF",
  WHITE:  "#FFFFFF",
  BLACK:  "#111111"
});

// Panel -> colour assignments. To re-skin a panel, change its value to
// another COLORS key here — no CSS or HTML change needed.
const THEME = Object.freeze({
  landing_field:      "LIME",   // landing view background field
  loading_field:      "BLUE",   // loading view background field
  result_field:       "BLUE",   // result view background field
  list_field:         "PURPLE", // band behind the result track list
  dropdown_accent:    "BLUE",   // picker dropdown highlight / hover
  note_mark:          "LIME"    // circled music-note mark by the wordmark
});

window.IMSONICHE_CONFIG = {
  // The style kit, exposed for app.js (which applies THEME as CSS vars).
  COLORS: COLORS,
  THEME: THEME,

  // ------------------------------------------------------------------
  // List build
  // ------------------------------------------------------------------
  // Tracks in the delivered list.
  list_size: 20,
  // Tied artists whose top tracks enter the candidate pool, and how
  // many top tracks per artist (stats.fm). The pool is scored whole;
  // the list is the selection from it.
  candidate_artists_cap: 10,
  tracks_per_artist: 10,
  // MusicBrainz recordings of the seed scanned for credit/sample/
  // cover ties. MusicBrainz runs at ~1 req/s etiquette and is slow:
  // it is fetched in the loading (background) phase only, never from
  // the search box.
  seed_recordings_limit: 100,

  // ------------------------------------------------------------------
  // Sources (all public, no keys)
  // ------------------------------------------------------------------
  wikidata_api: "https://www.wikidata.org/w/api.php",
  musicbrainz_api: "https://musicbrainz.org/ws/2",
  statsfm_api: "https://api.stats.fm/api/v1",
  deezer_api: "https://api.deezer.com",

  // ------------------------------------------------------------------
  // Popularity (arithmetic only — the original design).
  // Per-field provider chain, tried in order; a provider that
  // supplies nothing leaves the field missing, and missing is
  // neutral (contributes 0). "statsfm" fields are Spotify's own
  // popularity/follower numbers as carried by stats.fm. "deezer" is
  // the alternate provider: Deezer rank (0..~1,000,000 -> 0-100) and
  // nb_fan (with its own log10 saturation reference, since Deezer
  // fan counts run ~an order of magnitude below Spotify followers).
  // Deezer has returned HTTP 403 from some networks; the chain
  // degrades past an unreachable provider instead of failing.
  // ------------------------------------------------------------------
  popularity: {
    providers: ["statsfm", "deezer"],
    track_popularity_weight: 0.5,
    artist_popularity_weight: 0.3,
    followers_weight: 0.2,
    followers_log10_ref: 7.0,
    deezer_followers_log10_ref: 6.5,
    max_penalty: 0.7
  },

  // ------------------------------------------------------------------
  // Scoring (Jev, TypeSafe System One — the original rubric).
  // final = (weight_related * related + weight_new * new)
  //         * (1 - popularity_penalty), with the penalty waived when
  // Jev's is_significant answer is at/above the threshold.
  //
  // jev_proxy_url: Jev needs the operator's API key, and a key must
  // never ship in a static page — so the browser flow can only score
  // through a minimal key-holding proxy that accepts the System One
  // request shape ({model, state, questions}) and forwards it to
  // https://api.typesafe.ai/v1/systemone. No proxy is deployed with
  // this repo (see README). When jev_proxy_url is empty, builds
  // still complete: tracks are ranked by the popularity-adjusted
  // tie-strength fallback documented in app.js, and the result view
  // labels the list "unscored" so the two are never confused.
  // tools/build_list.py scores for real, offline, through the
  // operator's registered Jev credential.
  // ------------------------------------------------------------------
  jev: {
    model: "jev-1.16.0",
    batch_size: 25,
    proxy_url: ""
  },
  scoring: {
    weight_related: 0.6,
    weight_new: 0.4
  },
  significance: {
    enabled: true,
    threshold: 0.7
  },

  // Selection (the original mix constraints): no primary artist
  // exceeds this share of the list; per-credit-type floors reserve
  // the highest-scored tracks carrying each tie type before open
  // filling (subject to pool supply).
  selection: {
    per_artist_cap_pct: 0.10,
    per_type_floors: { writing: 5, production: 5, sample: 3, cover: 2 }
  }
};
