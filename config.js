// imsoniche — runtime configuration.
// Edit this file to point the frontend at a live backend, change the
// fake-door content, or re-skin the panels. No build step: the values
// below are read directly by app.js at load time.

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
  hero_field:         "PINK",   // band behind the result hero embed
  recent_picks_field: "PURPLE", // band behind the recent-picks embeds
  dropdown_accent:    "BLUE",   // picker dropdown highlight / hover
  note_mark:          "LIME"    // circled music-note mark by the wordmark
});

window.IMSONICHE_CONFIG = {
  // The style kit, exposed for app.js (which applies THEME as CSS vars).
  COLORS: COLORS,
  THEME: THEME,

  // Base URL of the playlist backend (empathetic-wifi/playlist).
  // The deployed API Gateway stage (playlist stack, us-east-1).
  api_base_url: "https://8u1mc1fjn3.execute-api.us-east-1.amazonaws.com/Prod",

  // true  -> all data comes from fixtures.js (fully functional demo).
  // false -> app.js calls the live API described in README.md.
  mock_mode: false,

  // "Recent picks" on the landing view: four Spotify playlist
  // IDs rendered as embed cards. These are Sam's own 20-track
  // "<artist> is so niche" playlists, distilled from his universe
  // playlists (connections only, no seed discography). Olivia Dean
  // is deliberately not a landing pick — she is the search demo.
  recent_pick_playlist_ids: [
    "1pbGwONa2F9zJBhGVHgp4K", // hiatus kaiyote is so niche
    "1PW4fFsV6UsucmfTDjQfVk", // cocteau twins is so niche
    "1TTcA1ojZHyHVAuBR39HWj", // ella more is so niche
    "5DMvakeqCqnrXS3fHVNxqa"  // nilüfer yanya is so niche
  ],
  // Card titles shown above each recent-pick embed, in the same
  // order as the IDs above.
  recent_pick_titles: [
    "hiatus kaiyote is so niche",
    "cocteau twins is so niche",
    "ella more is so niche",
    "nilüfer yanya is so niche"
  ],

  // The result view samples the ranked track list at these ranks
  // (log-spaced) to build its 8-unit track mosaic. Builds smaller
  // than 100 tracks scale the same log spread into their own range
  // (see sampledRanks in app.js), so the mosaic always shows eight
  // units.
  log_ranks: [1, 5, 10, 20, 40, 60, 80, 100]
};
