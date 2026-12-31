// imsoniche — mock-mode fixtures, in the exact payload shapes the
// list-mode backend returns (see README.md, "Backend contract").
// Loaded only when config.js has mock_mode: true; live mode never
// requests this file. Demo data: the candidates and the finished
// list are illustrative, and track links are Spotify search URLs
// (the payload's search-fallback form) rather than track IDs.
window.IMSONICHE_FIXTURES = (function () {
  "use strict";

  var CANDIDATES = [
    {
      name: "Olivia Dean",
      qid: null, mbid: null, spotify_id: null,
      description: "English singer-songwriter",
      born: 1999, died: null, type: "Person"
    },
    {
      name: "Olivia",
      qid: null, mbid: null, spotify_id: null,
      description: "Fictional demo candidate — the other Olivia",
      born: null, died: null, type: ""
    }
  ];

  function searchUrl(title, artist) {
    return "https://open.spotify.com/search/" +
      encodeURIComponent(title + " " + artist);
  }

  function track(rank, title, artist, via, types, related, isNew, sig, penalty) {
    var base = 0.6 * related + 0.4 * isNew;
    var override = sig >= 0.7;
    return {
      rank: rank, title: title, artist: artist,
      spotify_url: searchUrl(title, artist), link_kind: "search_fallback",
      ids: { spotify: null, statsfm: null, isrc: null },
      ties: [{ person_name: via, roles: ["featured artist"],
               link_types: types, via: "demo tie" }],
      scores: {
        related: related, new: isNew, significance: sig, base: base,
        popularity_penalty: override ? 0 : penalty, override: override,
        final: base * (1 - (override ? 0 : penalty))
      }
    };
  }

  var BUILD_RESULT = {
    job_id: "mock",
    status: "done",
    stage: "done",
    stage_timings: { "gathering ties": 9.4, "building pool": 3.1, "scoring": 1.8 },
    stage_stats: {
      "gathering ties": { musicbrainz_calls: 14, wikidata_calls: 2, statsfm_calls: 2, tied_artists: 18 },
      "building pool": { statsfm_calls: 21, pool_size: 64 },
      "scoring": { jev_calls: 3, jev_batches: 3, tracks_scored: 64, tracks_failed: 0, model: "jev-1.16.0" }
    },
    model: "jev-1.16.0",
    seed: { name: "Olivia Dean", qid: null, mbid: null, spotify_id: null },
    warnings: [],
    pool_size: 64,
    tracks: [
      track(1, "Demo Track One", "Demo Artist A", "Demo Artist A", ["production"], 0.92, 0.81, 0.12, 0.05),
      track(2, "Demo Track Two", "Demo Artist B", "Demo Artist B", ["writing"], 0.88, 0.74, 0.2, 0.1),
      track(3, "Demo Track Three", "Demo Artist C", "Demo Artist C", ["featured"], 0.85, 0.9, 0.05, 0.0),
      track(4, "Demo Track Four", "Demo Artist D", "Demo Artist D", ["sample"], 0.8, 0.66, 0.78, 0.4),
      track(5, "Demo Track Five", "Demo Artist E", "Demo Artist E", ["membership"], 0.77, 0.7, 0.1, 0.15),
      track(6, "Demo Track Six", "Demo Artist F", "Demo Artist F", ["cover"], 0.72, 0.83, 0.3, 0.05),
      track(7, "Demo Track Seven", "Demo Artist G", "Demo Artist G", ["production"], 0.7, 0.6, 0.08, 0.2),
      track(8, "Demo Track Eight", "Demo Artist H", "Demo Artist H", ["writing"], 0.66, 0.77, 0.15, 0.1)
    ]
  };

  function search(query) {
    var q = (query || "").toLowerCase();
    return {
      candidates: CANDIDATES.filter(function (c) {
        return c.name.toLowerCase().indexOf(q) !== -1 || q.indexOf("olivia") === 0;
      })
    };
  }

  return { search: search, build_result: BUILD_RESULT };
})();
