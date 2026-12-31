// imsoniche — app logic. Vanilla JS, no build step.
//
// LIST MODE. Views: landing -> loading -> result, switched by
// showView(). There is no imsoniche backend and no Spotify developer
// API anywhere in this flow (no credentials, no OAuth, no
// api.spotify.com): the whole build runs in the page against public,
// keyless sources —
//
//   identity    Wikidata candidate list for the picker (the user
//               picks; a search result is NEVER taken top-1 blindly),
//               cross-checked at build time against MusicBrainz
//               candidates merged on per-source IDs (QID, MBID,
//               Spotify artist ID from Wikidata P1902 / MusicBrainz
//               url-rels). Identity is stateless: records carry
//               per-source IDs only — no crosswalk registry, no
//               search cache.
//   ties        MusicBrainz relationships (membership, credits,
//               samples, covers, remixes), fetched in the loading
//               phase only: MusicBrainz is ~1 req/s and slow, so it
//               is background work, never per-keystroke.
//   tracks      stats.fm public API: each tied artist's top tracks
//               carry externalIds.spotify -> the track's
//               open.spotify.com/track/<id> URL; unresolved tracks
//               fall back to a Spotify search URL.
//   popularity  Arithmetic (config popularity weights), per-field
//               provider chain (stats.fm, then Deezer); a provider
//               that is unreachable or supplies nothing leaves the
//               field missing, and missing is neutral.
//   scoring     Jev (TypeSafe System One), the original rubric:
//               related / new / is_significant per track, batched,
//               final = (0.6*related + 0.4*new) * (1 - penalty),
//               penalty waived for significant tracks. Jev needs the
//               operator's key, which must never ship in a page, so
//               scoring runs only when config jev.proxy_url points
//               at a key-holding proxy; otherwise the build ranks by
//               the documented tie-strength fallback and the result
//               is labelled "unscored" (see config.js / README).
//
// tools/build_list.py runs this same pipeline as a batch job with
// real Jev scoring, and writes the artefacts under artefacts/.
(function () {
  "use strict";
  var CFG = window.IMSONICHE_CONFIG;

  var $ = function (id) { return document.getElementById(id); };
  var views = { landing: $("view-landing"), loading: $("view-loading"), result: $("view-result") };

  // ---------------------------------------------------------------- theme
  function applyTheme() {
    var root = document.documentElement.style;
    var map = {
      "--field-landing": "landing_field",
      "--field-loading": "loading_field",
      "--field-result": "result_field",
      "--field-list": "list_field",
      "--accent-dropdown": "dropdown_accent",
      "--note-mark": "note_mark"
    };
    Object.keys(map).forEach(function (cssVar) {
      var key = CFG.THEME[map[cssVar]];
      if (CFG.COLORS[key]) root.setProperty(cssVar, CFG.COLORS[key]);
    });
  }

  // ---------------------------------------------------------------- views
  function showView(name) {
    Object.keys(views).forEach(function (k) {
      var el = views[k];
      var active = k === name;
      el.hidden = !active;
      el.classList.toggle("is-active", active);
    });
    window.scrollTo(0, 0);
  }

  function fmtFull(n) { return n.toLocaleString("en-US"); }
  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }

  function fetchJson(url, signal) {
    return fetch(url, { signal: signal }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
      return r.json();
    });
  }

  // ------------------------------------------------------- MusicBrainz
  // Patient client: ~1 req/s pacing, long backoff on 429/503 (the
  // Dec 2026 coverage probe measured repeated 503s from shared
  // egress IPs). Build-phase only.
  var mbLast = 0;
  function mbGet(path) {
    var attempt = 0;
    function once() {
      var wait = 1050 - (Date.now() - mbLast);
      var gate = wait > 0 ? sleep(wait) : Promise.resolve();
      return gate.then(function () {
        mbLast = Date.now();
        return fetch(CFG.musicbrainz_api + path, {
          headers: { "Accept": "application/json" }
        });
      }).then(function (r) {
        if ((r.status === 429 || r.status === 503) && attempt < 6) {
          attempt++;
          return sleep(Math.min(30000, 4000 * attempt)).then(once);
        }
        if (!r.ok) throw new Error("MusicBrainz HTTP " + r.status);
        return r.json();
      });
    }
    return once();
  }

  // ---------------------------------------------------------------- data
  // Picker search: Wikidata candidates ONLY (fast, keystroke-safe).
  // Each candidate is enriched in one batched claims call (Spotify
  // artist IDs P1902, birth/death years) and, for the row image,
  // matched against stats.fm's artist search by Spotify ID.
  // The user picks the artist — disambiguation is the candidate
  // list itself, with descriptions and life dates on every row.
  function apiSearch(query, signal) {
    var wdUrl = CFG.wikidata_api + "?action=wbsearchentities&search=" +
      encodeURIComponent(query) + "&language=en&format=json&limit=10&origin=*";
    return fetchJson(wdUrl, signal).then(function (res) {
      var hits = res.search || [];
      if (!hits.length) return { artists: [] };
      var ids = hits.map(function (h) { return h.id; }).join("|");
      var claimsUrl = CFG.wikidata_api + "?action=wbgetentities&ids=" +
        encodeURIComponent(ids) + "&props=claims&format=json&origin=*";
      var sfUrl = CFG.statsfm_api + "/search?query=" + encodeURIComponent(query) +
        "&type=artist&limit=10";
      return Promise.all([
        fetchJson(claimsUrl, signal).catch(function () { return {}; }),
        fetchJson(sfUrl, signal).catch(function () { return {}; })
      ]).then(function (pair) {
        var entities = (pair[0] && pair[0].entities) || {};
        var sfArtists = ((pair[1] || {}).items || {}).artists || [];
        var sfBySpotify = {};
        sfArtists.forEach(function (a) {
          ((a.externalIds || {}).spotify || []).forEach(function (sid) {
            if (!sfBySpotify[sid]) sfBySpotify[sid] = a;
          });
        });
        return {
          artists: hits.map(function (h) {
            var claims = (entities[h.id] || {}).claims || {};
            function firstTime(prop) {
              var list = claims[prop] || [];
              for (var i = 0; i < list.length; i++) {
                var v = list[i].mainsnak && list[i].mainsnak.datavalue &&
                        list[i].mainsnak.datavalue.value;
                if (v && v.time) return v.time.replace(/^\+/, "").split("-")[0];
              }
              return null;
            }
            var spotifyIds = ((claims.P1902 || []).map(function (c) {
              var v = c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
              return typeof v === "string" ? v : null;
            }).filter(Boolean));
            var sf = spotifyIds.map(function (sid) { return sfBySpotify[sid]; })
                               .filter(Boolean)[0] || null;
            return {
              qid: h.id,
              name: h.label || "",
              description: h.description || "",
              born: firstTime("P569"),
              died: firstTime("P570"),
              spotify_artist_ids: spotifyIds,
              spotify_id: spotifyIds[0] || null,
              image_url: sf ? sf.image : null,
              statsfm_id: sf ? sf.id : null
            };
          })
        };
      });
    });
  }

  function spotifyArtistUrl(a) {
    return a.spotify_id ? "https://open.spotify.com/artist/" + a.spotify_id : null;
  }

  // ---------------------------------------------------------------- picker
  var searchInput = $("artist-search");
  var picker = $("picker");
  var debounce = null;
  var currentArtists = [];
  var hotIndex = -1;

  function setHot(i, scroll) {
    var rows = picker.querySelectorAll(".picker__row");
    if (!rows.length) {
      hotIndex = -1;
      searchInput.removeAttribute("aria-activedescendant");
      return;
    }
    hotIndex = ((i % rows.length) + rows.length) % rows.length;
    rows.forEach(function (r, j) {
      var hot = j === hotIndex;
      r.classList.toggle("is-hot", hot);
      r.setAttribute("aria-selected", hot ? "true" : "false");
    });
    searchInput.setAttribute("aria-activedescendant", rows[hotIndex].id);
    if (scroll) rows[hotIndex].scrollIntoView({ block: "nearest" });
  }

  function hotArtist() {
    return (hotIndex >= 0 && hotIndex < currentArtists.length)
      ? currentArtists[hotIndex] : null;
  }

  function lifeLine(a) {
    var life = "";
    if (a.born) life = a.born + (a.died ? "–" + a.died : "–");
    else if (a.died) life = "died " + a.died;
    return [a.description, life].filter(Boolean).join(" · ");
  }

  function renderPicker(artists) {
    currentArtists = artists;
    picker.innerHTML = "";
    if (!artists.length) {
      hotIndex = -1;
      searchInput.removeAttribute("aria-activedescendant");
      picker.hidden = true;
      searchInput.setAttribute("aria-expanded", "false");
      return;
    }
    artists.forEach(function (a, i) {
      var li = document.createElement("li");
      li.className = "picker__row";
      li.id = "picker-row-" + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      var img = a.image_url
        ? '<img class="picker__img" alt="" src="' + a.image_url + '">'
        : '<svg class="picker__img picker__img--placeholder" viewBox="0 0 64 64" aria-hidden="true"><use href="#note-mark-art"/></svg>';
      // Row = name + the disambiguation evidence (Wikidata
      // description, life dates). Several same-name artists are the
      // normal case (the Steve Lacy lesson: the modern artist was
      // candidate #3, behind a deceased jazz saxophonist) — the row
      // the user clicks is the resolution, never the first row by
      // default. Plus a Spotify icon link to the artist on Spotify.
      var aUrl = spotifyArtistUrl(a);
      li.innerHTML = img +
        '<span class="picker__main"><span class="picker__name"></span>' +
        '<span class="picker__desc"></span></span>' +
        (aUrl
          ? '<a class="picker__spotify" target="_blank" rel="noopener">' +
              '<img src="assets/spotify-icon-black.png" alt="" width="24" height="24"></a>'
          : "");
      li.querySelector(".picker__name").textContent = a.name;
      li.querySelector(".picker__desc").textContent = lifeLine(a);
      var aLink = li.querySelector(".picker__spotify");
      if (aLink) {
        aLink.href = aUrl;
        aLink.setAttribute("aria-label", a.name + " on Spotify");
        aLink.addEventListener("click", function (e) { e.stopPropagation(); });
      }
      li.addEventListener("click", function () { pickArtist(a); });
      li.addEventListener("mouseenter", function () { setHot(i); });
      picker.appendChild(li);
    });
    setHot(0);
    picker.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
  }

  var SEARCH_DEBOUNCE_MS = 150;
  var searchSeq = 0;
  var searchAbort = null;

  function cancelSearch() {
    searchSeq++;
    if (searchAbort) { searchAbort.abort(); searchAbort = null; }
  }

  function runSearch(q) {
    cancelSearch();
    if (!q.trim()) { renderPicker([]); return; }
    var seq = searchSeq;
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    searchAbort = ctrl;
    apiSearch(q, ctrl ? ctrl.signal : undefined)
      .then(function (res) {
        if (seq !== searchSeq) return;
        renderPicker(res.artists || []);
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
      });
  }

  searchInput.addEventListener("input", function () {
    clearTimeout(debounce);
    var q = searchInput.value;
    debounce = setTimeout(function () { runSearch(q); }, SEARCH_DEBOUNCE_MS);
  });
  searchInput.addEventListener("keydown", function (e) {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !picker.hidden && currentArtists.length) {
      e.preventDefault();
      setHot(hotIndex + (e.key === "ArrowDown" ? 1 : -1), true);
    }
    if (e.key === "Enter" && hotArtist()) pickArtist(hotArtist());
    if (e.key === "Escape") { cancelSearch(); renderPicker([]); }
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest(".searchwrap")) { cancelSearch(); renderPicker([]); }
  });
  $("search-go").addEventListener("click", function () {
    if (hotArtist()) pickArtist(hotArtist());
    else runSearch(searchInput.value);
  });

  // ---------------------------------------------------------------- loading
  var pendingResult = null;
  var pendingArtist = null;
  var loadingDone = false;

  function setLoadingStage(text) { $("loading-lcd").textContent = text; }

  function finishLoading() {
    if (loadingDone || !pendingResult) return;
    loadingDone = true;
    renderResult(pendingArtist, pendingResult);
    showView("result");
  }

  function failLoading() {
    if (loadingDone) return;
    loadingDone = true;
    $("loader").hidden = true;
    $("loading-lcd").hidden = true;
    $("loading-failed").hidden = false;
  }

  function resetLoading() {
    $("loader").hidden = false;
    $("loading-lcd").hidden = false;
    $("loading-failed").hidden = true;
  }

  $("loading-back").addEventListener("click", function () {
    showView("landing");
  });

  function pickArtist(artist) { startBuild(artist); }

  function startBuild(artist) {
    pendingArtist = artist;
    pendingResult = null;
    loadingDone = false;
    cancelSearch();
    renderPicker([]);
    showView("loading");
    resetLoading();
    setLoadingStage("resolving artist…");
    buildList(artist).then(function (result) {
      pendingResult = result;
      finishLoading();
    }).catch(function () { failLoading(); });
  }

  // ------------------------------------------------------- build pipeline
  // Mirrors tools/build_list.py step for step.

  function mbArtistSpotifyIds(mbid) {
    return mbGet("/artist/" + mbid + "?inc=url-rels&fmt=json").then(function (ent) {
      var ids = [];
      (ent.relations || []).forEach(function (rel) {
        var url = (rel.url || {}).resource || "";
        var m = url.match(/open\.spotify\.com\/artist\/([A-Za-z0-9]+)/);
        if (m) ids.push(m[1]);
      });
      return ids;
    }).catch(function () { return []; });
  }

  // Resolve the seed's MusicBrainz candidate: the candidate whose
  // url-rels carry the Spotify artist ID the user picked on
  // Wikidata. Never the search top-1 alone.
  function resolveSeedMbid(picked) {
    var q = '/artist/?query=artist:"' + encodeURIComponent(picked.name) +
            '"&limit=10&fmt=json';
    return mbGet(q).then(function (res) {
      var cands = (res.artists || []).filter(function (a) {
        return a.name && a.name.toLowerCase() === picked.name.toLowerCase() &&
               (a.type === "Person" || a.type === "Group" || !a.type);
      });
      var chain = Promise.resolve(null);
      cands.forEach(function (c) {
        chain = chain.then(function (found) {
          if (found) return found;
          if (!picked.spotify_id) return null;
          return mbArtistSpotifyIds(c.id).then(function (ids) {
            return ids.indexOf(picked.spotify_id) >= 0 ? c.id : null;
          });
        });
      });
      return chain.then(function (found) {
        if (found) return found;
        return cands.length ? cands[0].id : null; // recorded fallback: no ID agreement
      });
    }).catch(function () { return null; });
  }

  var ROLE_TO_LINK = [
    ["remix", "remix"], ["sample", "sample"], ["cover", "cover"],
    ["producer", "production"], ["programming", "production"],
    ["arrang", "production"], ["composer", "writing"], ["writer", "writing"],
    ["lyric", "writing"], ["engineer", "technical"], ["mix", "technical"],
    ["mastering", "technical"], ["vocal", "performance"], ["guitar", "performance"],
    ["bass", "performance"], ["drum", "performance"], ["performer", "performance"],
    ["instrument", "performance"]
  ];
  function linkTypeFor(role) {
    var r = (role || "").toLowerCase();
    for (var i = 0; i < ROLE_TO_LINK.length; i++) {
      if (r.indexOf(ROLE_TO_LINK[i][0]) >= 0) return ROLE_TO_LINK[i][1];
    }
    return "performance";
  }

  function collectTies(seedMbid, seedName) {
    var tied = {};
    function add(mbid, name, tie) {
      if (!name || (mbid && mbid === seedMbid) ||
          name.toLowerCase() === seedName.toLowerCase()) return;
      var key = mbid || ("name:" + name.toLowerCase());
      var slot = tied[key] || (tied[key] = {
        name: name, mbid: mbid || "", spotify_ids: [], ties: [], strength: 0
      });
      slot.ties.push(tie);
      slot.strength++;
    }
    setLoadingStage("digging through credits…");
    return mbGet("/artist/" + seedMbid + "?inc=artist-rels+url-rels&fmt=json")
      .catch(function () { return {}; })
      .then(function (seedEnt) {
        var bands = [];
        (seedEnt.relations || []).forEach(function (rel) {
          var rtype = (rel.type || "").toLowerCase();
          var artist = rel.artist || {};
          if (rtype.indexOf("member of band") >= 0 && rel.direction !== "backward") {
            bands.push([artist.id, artist.name]);
            add(artist.id, artist.name, {
              person_name: artist.name, roles: ["member of band"],
              link_types: ["membership"],
              via: seedName + " is a member of " + artist.name
            });
          } else if (["collaboration", "vocal supporting", "instrument supporting"]
                       .indexOf(rtype) >= 0) {
            add(artist.id, artist.name, {
              person_name: artist.name, roles: [rel.type],
              link_types: ["performance"],
              via: "MusicBrainz artist relation: " + rel.type
            });
          }
        });
        var chain = Promise.resolve();
        bands.forEach(function (band) {
          chain = chain.then(function () {
            return mbGet("/artist/" + band[0] + "?inc=artist-rels&fmt=json")
              .catch(function () { return {}; })
              .then(function (bandEnt) {
                (bandEnt.relations || []).forEach(function (rel) {
                  if ((rel.type || "").toLowerCase().indexOf("member") < 0) return;
                  var artist = rel.artist || {};
                  add(artist.id, artist.name, {
                    person_name: artist.name, roles: ["band member"],
                    link_types: ["membership"],
                    via: "fellow member of " + band[1] + " with " + seedName
                  });
                });
              });
          });
        });
        return chain;
      })
      .then(function () {
        return mbGet("/recording?artist=" + seedMbid +
          "&inc=artist-credits+recording-rels+work-rels+artist-rels&limit=" +
          CFG.seed_recordings_limit + "&fmt=json")
          .catch(function () { return { recordings: [] }; });
      })
      .then(function (res) {
        (res.recordings || []).forEach(function (rec) {
          var title = rec.title || "";
          (rec.relations || []).forEach(function (rel) {
            var rtype = (rel.type || "").toLowerCase();
            if (rel["target-type"] === "artist" && rel.artist) {
              add(rel.artist.id, rel.artist.name, {
                person_name: rel.artist.name, roles: [rel.type],
                link_types: [linkTypeFor(rel.type)],
                via: rel.type + ' on seed recording "' + title + '"'
              });
            } else if (rel["target-type"] === "recording" && rel.recording) {
              var lt = rtype.indexOf("sample") >= 0 ? "sample"
                     : rtype.indexOf("cover") >= 0 ? "cover"
                     : rtype.indexOf("remix") >= 0 ? "remix" : null;
              if (!lt) return;
              (rel.recording["artist-credit"] || []).forEach(function (c) {
                var a = c.artist || {};
                add(a.id, a.name, {
                  person_name: a.name, roles: [rel.type], link_types: [lt],
                  via: 'seed recording "' + title + '" — ' + rel.type +
                       ' — "' + (rel.recording.title || "") + '"'
                });
              });
            } else if (rel["target-type"] === "work" && rel.work) {
              ((rel.work.relations) || []).forEach(function (wrel) {
                if (wrel["target-type"] === "artist" && wrel.artist) {
                  add(wrel.artist.id, wrel.artist.name, {
                    person_name: wrel.artist.name, roles: [wrel.type || "writer"],
                    link_types: ["writing"],
                    via: (wrel.type || "writer") + ' of the work behind seed recording "' + title + '"'
                  });
                }
              });
            }
          });
        });
        return Object.keys(tied).map(function (k) { return tied[k]; })
          .sort(function (a, b) { return b.strength - a.strength; })
          .slice(0, CFG.candidate_artists_cap);
      });
  }

  // ------------------------------------------------------------- stats.fm
  function statsfmSearchArtists(name) {
    return fetchJson(CFG.statsfm_api + "/search?query=" +
      encodeURIComponent(name) + "&type=artist&limit=10")
      .then(function (res) { return ((res.items || {}).artists) || []; })
      .catch(function () { return []; });
  }
  function statsfmArtist(id) {
    return fetchJson(CFG.statsfm_api + "/artists/" + id)
      .then(function (res) { return res.item || {}; })
      .catch(function () { return {}; });
  }
  function statsfmTopTracks(id, limit) {
    return fetchJson(CFG.statsfm_api + "/artists/" + id + "/tracks?limit=" + limit)
      .then(function (res) { return res.items || []; })
      .catch(function () { return []; });
  }

  // ------------------------------------------------------------- popularity
  var deezerDown = false;
  function deezerArtist(name) {
    if (deezerDown || CFG.popularity.providers.indexOf("deezer") < 0) {
      return Promise.resolve(null);
    }
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 5000) : null;
    return fetch(CFG.deezer_api + "/search/artist?q=" + encodeURIComponent(name),
                 ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) { if (!r.ok) throw new Error("deezer " + r.status); return r.json(); })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        var data = res.data || [];
        for (var i = 0; i < data.length; i++) {
          if ((data[i].name || "").toLowerCase() === name.toLowerCase()) return data[i];
        }
        return data[0] || null;
      })
      .catch(function () { deezerDown = true; return null; });
  }
  function normalizeDeezerRank(rank) {
    if (rank === null || rank === undefined) return null;
    return Math.max(0, Math.min(100, Math.round(rank * 100 / 1000000)));
  }
  // Port of the original popularity math: missing fields are neutral.
  function popularityPenalty(trackPop, artistPop, followers, followersRef) {
    var p = CFG.popularity;
    trackPop = trackPop || 0; artistPop = artistPop || 0; followers = followers || 0;
    var ref = followersRef || p.followers_log10_ref;
    var followersTerm = followers > 0 ? Math.min(1, Math.log10(followers) / ref) : 0;
    var raw = p.track_popularity_weight * (trackPop / 100) +
              p.artist_popularity_weight * (artistPop / 100) +
              p.followers_weight * followersTerm;
    var wsum = p.track_popularity_weight + p.artist_popularity_weight + p.followers_weight;
    return Math.max(0, Math.min(p.max_penalty, raw * p.max_penalty / Math.max(1e-9, wsum)));
  }

  // ------------------------------------------------------------- Jev scoring
  var JEV_QUESTIONS = {
    related: { type: "noul", instructions: "Is this track specifically relevant to understanding the seed artist and their musical universe, through the people who made it and its connection to the seed artist, rather than being generically similar music?" },
    new: { type: "noul", instructions: "Would this track expand the music taste of an average listener who likes the seed artist — a discovery for them rather than something they have already absorbed?" },
    is_significant: { type: "noul", instructions: "Is this track significant in the sense of being influential, genre-changing, era-defining, or artist-defining — rather than merely commercially successful?" }
  };
  var JEV_GUIDELINES = "Guidelines: multiple independent ties (different people) accumulate — a track linked through several people is more embedded in the seed's universe. One person holding several roles on a single connection is one strong tie, not several ties. Significance is never commercial success alone.";

  function tieLines(cand) {
    return cand.ties.map(function (t) {
      return "- " + t.person_name + ": roles [" + t.roles.join(", ") +
             "], link types [" + t.link_types.join(", ") + "], " + t.via;
    });
  }
  function independentTies(cand) {
    var seen = {};
    cand.ties.forEach(function (t) { seen[t.person_name] = true; });
    return Object.keys(seen).length;
  }
  function renderState(seedName, cand) {
    return "Seed artist: " + seedName + "\n" +
      'Candidate track: "' + cand.title + '" by ' + cand.artist +
      " (" + (cand.release_date || "") + ", " + (cand.album_type || "") +
      ' "' + (cand.album_name || "") + '")\n' +
      "Connection to the seed artist:\n" +
      (tieLines(cand).join("\n") || "- (none recorded)") +
      "\nIndependent ties: " + independentTies(cand) + "\n" + JEV_GUIDELINES;
  }
  function renderBlockState(seedName, block) {
    var parts = ["Seed artist: " + seedName,
                 "Score each of the " + block.length + " tracks below independently.",
                 JEV_GUIDELINES];
    block.forEach(function (cand, i) {
      parts.push("\nTrack " + i + ': "' + cand.title + '" by ' + cand.artist +
        " (" + (cand.release_date || "") + ", " + (cand.album_type || "") +
        ' "' + (cand.album_name || "") + '")\n' +
        "Connection to the seed artist:\n" +
        (tieLines(cand).join("\n") || "- (none recorded)") +
        "\nIndependent ties: " + independentTies(cand));
    });
    return parts.join("\n");
  }
  function blockQuestions(block) {
    var questions = {};
    block.forEach(function (_, i) {
      Object.keys(JEV_QUESTIONS).forEach(function (key) {
        questions["t" + i + "_" + key] = {
          type: "noul",
          instructions: "For track " + i + " only: " + JEV_QUESTIONS[key].instructions
        };
      });
    });
    return questions;
  }
  function parseNoul(v) {
    if (typeof v === "number") return v;
    if (v && typeof v.noul === "number") return v.noul;
    throw new Error("not a Noul answer");
  }
  function jevAsk(state, questions) {
    return fetch(CFG.jev.proxy_url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: CFG.jev.model, state: state, questions: questions })
    }).then(function (r) {
      if (!r.ok) throw new Error("jev proxy HTTP " + r.status);
      return r.json();
    }).then(function (data) {
      var out = {};
      Object.keys(data.answers || {}).forEach(function (k) {
        out[k] = parseNoul(data.answers[k]);
      });
      return out;
    });
  }
  function finalizeScore(cand, a) {
    var base = CFG.scoring.weight_related * (a.related || 0) +
               CFG.scoring.weight_new * (a.new || 0);
    var override = CFG.significance.enabled &&
                   (a.is_significant || 0) >= CFG.significance.threshold;
    var eff = override ? 0 : cand.popularity_penalty;
    return {
      related: a.related || 0, new: a.new || 0, significance: a.is_significant || 0,
      base_score: base, popularity_penalty: cand.popularity_penalty,
      significance_override: override, final_score: base * (1 - eff),
      scored_by: "jev"
    };
  }
  // Fallback when no Jev proxy is configured: rank by tie strength
  // through the same popularity penalty, and SAY SO — the result is
  // labelled unscored, never passed off as a Jev score.
  function fallbackScore(cand) {
    var base = Math.min(1, independentTies(cand) / 3);
    return {
      related: null, new: null, significance: null,
      base_score: base, popularity_penalty: cand.popularity_penalty,
      significance_override: false,
      final_score: base * (1 - cand.popularity_penalty),
      scored_by: "tie-strength fallback (unscored)"
    };
  }
  function scorePool(seedName, pool) {
    if (!CFG.jev.proxy_url) {
      pool.forEach(function (cand) { cand.scores = fallbackScore(cand); });
      return Promise.resolve({ scored: pool.slice(), failed: 0, jev: false });
    }
    setLoadingStage("scoring with jev…");
    var bs = CFG.jev.batch_size;
    var blocks = [];
    for (var i = 0; i < pool.length; i += bs) blocks.push(pool.slice(i, i + bs));
    var scored = [], failed = 0;
    var chain = Promise.resolve();
    blocks.forEach(function (block) {
      chain = chain.then(function () {
        return jevAsk(renderBlockState(seedName, block), blockQuestions(block))
          .then(function (raw) {
            var answers = {};
            block.forEach(function (_, i) {
              try {
                answers[i] = {
                  related: raw["t" + i + "_related"], new: raw["t" + i + "_new"],
                  is_significant: raw["t" + i + "_is_significant"]
                };
                if (answers[i].related === undefined) throw new Error("incomplete");
              } catch (e) { /* per-track fallback below */ }
            });
            return answers;
          })
          .catch(function () { return {}; })
          .then(function (answers) {
            var inner = Promise.resolve();
            block.forEach(function (cand, i) {
              inner = inner.then(function () {
                if (answers[i]) {
                  cand.scores = finalizeScore(cand, answers[i]);
                  scored.push(cand);
                  return null;
                }
                return jevAsk(renderState(seedName, cand), JEV_QUESTIONS)
                  .then(function (a) { cand.scores = finalizeScore(cand, a); scored.push(cand); })
                  .catch(function () { failed++; });
              });
            });
            return inner;
          });
      });
    });
    return chain.then(function () {
      scored.sort(function (a, b) { return b.scores.final_score - a.scores.final_score; });
      return { scored: scored, failed: failed, jev: true };
    });
  }

  // ------------------------------------------------------------- selection
  // Port of the original mix-constrained selection.
  function selectTop(scored, size) {
    var ranked = scored.slice().sort(function (a, b) {
      return b.scores.final_score - a.scores.final_score;
    });
    if (ranked.length <= size) return ranked;
    var cap = Math.max(1, Math.ceil(size * CFG.selection.per_artist_cap_pct));
    var floors = CFG.selection.per_type_floors || {};
    var chosen = [], chosenSet = {}, perArtist = {};
    function tryAdd(s, respectCap) {
      if (chosenSet[s._key] || chosen.length >= size) return false;
      if (respectCap && (perArtist[s.artist] || 0) >= cap) return false;
      chosen.push(s); chosenSet[s._key] = true;
      perArtist[s.artist] = (perArtist[s.artist] || 0) + 1;
      return true;
    }
    Object.keys(floors).forEach(function (lt) {
      var added = 0;
      ranked.forEach(function (s) {
        if (added >= floors[lt]) return;
        if (s.link_types.indexOf(lt) >= 0 && tryAdd(s, true)) added++;
      });
    });
    ranked.forEach(function (s) { tryAdd(s, true); });
    if (chosen.length < size) ranked.forEach(function (s) { tryAdd(s, false); });
    return chosen.sort(function (a, b) { return b.scores.final_score - a.scores.final_score; });
  }

  // ------------------------------------------------------------- the build
  function buildList(picked) {
    var warnings = [];
    return resolveSeedMbid(picked).then(function (seedMbid) {
      if (!seedMbid) {
        warnings.push("musicbrainz: no MBID resolved for the seed; ties skipped");
        return { seedMbid: null, tied: [] };
      }
      return collectTies(seedMbid, picked.name).then(function (tied) {
        return { seedMbid: seedMbid, tied: tied };
      });
    }).then(function (ctx) {
      setLoadingStage("resolving tracks on stats.fm…");
      var pool = [];
      var seenSpotify = {};
      var chain = Promise.resolve();
      ctx.tied.forEach(function (t) {
        chain = chain.then(function () {
          var idsReady = (t.mbid && !t.spotify_ids.length)
            ? mbArtistSpotifyIds(t.mbid).then(function (ids) { t.spotify_ids = ids; })
            : Promise.resolve();
          return idsReady.then(function () {
            return statsfmSearchArtists(t.name).then(function (cands) {
              var match = null, verified = false;
              cands.forEach(function (a) {
                var ids = (a.externalIds || {}).spotify || [];
                if (!match && ids.some(function (sid) {
                  return t.spotify_ids.indexOf(sid) >= 0;
                })) { match = a; verified = true; }
              });
              if (!match) {
                match = cands.filter(function (a) {
                  return a.name.toLowerCase() === t.name.toLowerCase();
                })[0] || null;
              }
              if (!match) {
                warnings.push("stats.fm: no artist match for tied artist " + t.name);
                return null;
              }
              return statsfmArtist(match.id).then(function (rec) {
                var aPop = (rec.spotifyPopularity !== undefined) ? rec.spotifyPopularity : null;
                var aFol = (rec.followers !== undefined) ? rec.followers : null;
                var ref = null;
                var popReady = (aPop === null || aFol === null)
                  ? deezerArtist(t.name).then(function (dz) {
                      if (!dz) return;
                      if (aPop === null) {
                        aPop = dz.popularity !== undefined && dz.popularity !== null
                          ? dz.popularity : normalizeDeezerRank(dz.rank);
                      }
                      if (aFol === null && dz.nb_fan !== undefined && dz.nb_fan !== null) {
                        aFol = dz.nb_fan;
                        ref = CFG.popularity.deezer_followers_log10_ref;
                      }
                    })
                  : Promise.resolve();
                return popReady.then(function () {
                  return statsfmTopTracks(match.id, CFG.tracks_per_artist)
                    .then(function (tracks) {
                      tracks.forEach(function (tr) {
                        var artists = tr.artists || [];
                        if (!artists.length) return;
                        var primary = artists[0].name;
                        if (primary.toLowerCase() === picked.name.toLowerCase()) return;
                        var spIds = (tr.externalIds || {}).spotify || [];
                        var spId = spIds[0] || null;
                        if (spId && seenSpotify[spId]) return;
                        if (spId) seenSpotify[spId] = true;
                        // One TieFact per person: several roles for
                        // one person are one strong tie, not several.
                        var byPerson = {};
                        t.ties.forEach(function (tie) {
                          var slot = byPerson[tie.person_name] ||
                            (byPerson[tie.person_name] = {
                              person_name: tie.person_name, roles: [],
                              link_types: [], via: tie.via });
                          tie.roles.forEach(function (r) {
                            if (slot.roles.indexOf(r) < 0) slot.roles.push(r);
                          });
                          tie.link_types.forEach(function (lt) {
                            if (slot.link_types.indexOf(lt) < 0) slot.link_types.push(lt);
                          });
                        });
                        var ties = Object.keys(byPerson).map(function (k) { return byPerson[k]; });
                        var linkTypes = {};
                        ties.forEach(function (tie) {
                          tie.link_types.forEach(function (lt) { linkTypes[lt] = true; });
                        });
                        if (artists.slice(1).some(function (a) {
                          return a.name.toLowerCase() === picked.name.toLowerCase();
                        })) {
                          ties.push({
                            person_name: picked.name, roles: ["featured artist"],
                            link_types: ["featured"],
                            via: picked.name + " is a featured artist on this track"
                          });
                          linkTypes.featured = true;
                        }
                        var album = (tr.albums || [])[0] || {};
                        pool.push({
                          _key: spId || ("statsfm:" + tr.id),
                          title: tr.name, artist: primary,
                          album_name: album.name || "", album_type: "",
                          release_date: "", image_url: album.image || "",
                          statsfm_id: tr.id, isrc: tr.isrc || null,
                          spotify_id: spId,
                          spotify_url: spId
                            ? "https://open.spotify.com/track/" + spId
                            : "https://open.spotify.com/search/" +
                              encodeURIComponent(tr.name + " " + primary),
                          link_kind: spId ? "track" : "search_fallback",
                          ties: ties,
                          link_types: Object.keys(linkTypes),
                          popularity_penalty: popularityPenalty(
                            tr.spotifyPopularity !== undefined ? tr.spotifyPopularity : null,
                            aPop, aFol, ref)
                        });
                      });
                    });
                });
              });
            });
          });
        });
      });
      return chain.then(function () { return { pool: pool, warnings: warnings, seedMbid: ctx.seedMbid }; });
    }).then(function (ctx) {
      return scorePool(picked.name, ctx.pool).then(function (res) {
        var selected = selectTop(res.scored, CFG.list_size);
        selected.forEach(function (t, i) { t.rank = i + 1; });
        return {
          seed: picked, seed_mbid: ctx.seedMbid, tracks: selected,
          pool_size: ctx.pool.length, scored_count: res.scored.length,
          failed_count: res.failed, jev_scored: res.jev, warnings: ctx.warnings
        };
      });
    });
  }

  // ---------------------------------------------------------------- result
  function shareText(result) {
    var lines = [result.seed.name + " is so niche — a scored list from imsoniche", ""];
    result.tracks.forEach(function (t) {
      lines.push(t.rank + ". " + t.title + " — " + t.artist + " — " + t.spotify_url);
    });
    return lines.join("\n");
  }

  function renderResult(artist, result) {
    $("result-lcd").textContent =
      artist.name.toLowerCase() + " is so niche · " + result.tracks.length + " tracks" +
      (result.jev_scored ? " · scored with jev" : " · unscored (no jev proxy)");

    var list = $("tracklist");
    list.innerHTML = "";
    result.tracks.forEach(function (t) {
      var li = document.createElement("li");
      li.className = "track-row";
      var tieText = t.ties.map(function (tie) {
        return tie.person_name + " (" + tie.link_types.join(", ") + ")";
      }).join("; ");
      var s = t.scores;
      var scoreText = s.scored_by === "jev"
        ? "score " + s.final_score.toFixed(3) +
          " · related " + s.related.toFixed(2) + ", new " + s.new.toFixed(2) +
          ", significant " + s.significance.toFixed(2) +
          " · popularity penalty " + s.popularity_penalty.toFixed(2) +
          (s.significance_override ? " (waived: significant)" : "")
        : "unscored · tie-strength " + s.final_score.toFixed(3) +
          " · popularity penalty " + s.popularity_penalty.toFixed(2);
      li.innerHTML =
        '<span class="track-row__rank"></span>' +
        '<a class="track-row__art" target="_blank" rel="noopener"></a>' +
        '<span class="track-row__main">' +
          '<span class="track-row__title"><b></b></span>' +
          '<span class="track-row__artist"></span>' +
          '<span class="track-row__ties"></span>' +
          '<span class="track-row__score"></span>' +
        '</span>' +
        '<a class="track-row__spotify" target="_blank" rel="noopener">' +
          '<img src="assets/spotify-icon-white.png" alt="" width="24" height="24"></a>';
      li.querySelector(".track-row__rank").textContent = t.rank;
      var art = li.querySelector(".track-row__art");
      art.href = t.spotify_url;
      if (t.image_url) {
        var img = document.createElement("img");
        img.className = "track-row__cover";
        img.alt = "";
        img.src = t.image_url;
        art.appendChild(img);
      } else {
        art.innerHTML = '<svg class="track-row__cover track-row__cover--placeholder" viewBox="0 0 64 64" aria-hidden="true"><use href="#note-mark-art"/></svg>';
      }
      li.querySelector(".track-row__title b").textContent = t.title;
      li.querySelector(".track-row__artist").textContent = t.artist;
      li.querySelector(".track-row__ties").textContent = tieText;
      li.querySelector(".track-row__score").textContent = scoreText;
      var icon = li.querySelector(".track-row__spotify");
      icon.href = t.spotify_url;
      icon.setAttribute("aria-label", t.title + " by " + t.artist + " on Spotify");
      list.appendChild(li);
    });

    $("share-list").onclick = function () {
      var text = shareText(result);
      if (navigator.share) {
        navigator.share({ title: artist.name + " is so niche", text: text })
          .catch(function () { /* user dismissed the sheet */ });
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          $("share-list").textContent = "copied to clipboard";
          setTimeout(function () { $("share-list").textContent = "share this list"; }, 2000);
        });
      }
    };
  }

  $("explore-another").addEventListener("click", function () {
    searchInput.value = "";
    renderPicker([]);
    showView("landing");
  });

  // ---------------------------------------------------------------- boot
  applyTheme();
  showView("landing");
})();
