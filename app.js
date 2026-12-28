// imsoniche — app logic. Vanilla JS, no build step.
//
// Views: landing -> loading -> result, switched by showView().
// Data: fixtures.js in mock mode, the live API in live mode
// (contracts in README.md).
(function () {
  "use strict";
  var CFG = window.IMSONICHE_CONFIG;
  var FIX = window.IMSONICHE_FIXTURES;

  var $ = function (id) { return document.getElementById(id); };
  var views = { landing: $("view-landing"), loading: $("view-loading"), result: $("view-result") };

  // ---------------------------------------------------------------- theme
  // Panel colours are config-driven: COLORS is the only place panel
  // hexes live; THEME maps panels -> COLORS keys; here we publish
  // them as CSS custom properties for styles.css to consume.
  function applyTheme() {
    var root = document.documentElement.style;
    var map = {
      "--field-landing": "landing_field",
      "--field-loading": "loading_field",
      "--field-result": "result_field",
      "--field-hero": "hero_field",
      "--field-recent": "recent_picks_field",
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

  // ---------------------------------------------------------------- data
  function apiSearch(query, signal) {
    if (CFG.mock_mode) return Promise.resolve(FIX.search(query));
    return fetch(CFG.api_base_url + "/search?q=" + encodeURIComponent(query), { signal: signal })
      .then(function (r) { return r.json(); });
  }

  function apiBuild(artistId) {
    if (CFG.mock_mode) return Promise.resolve(FIX.build_result);
    return fetch(CFG.api_base_url + "/universes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artist_id: artistId })
    }).then(function () { return pollBuild(artistId); });
  }

  // Live-mode status polling, against the deployed backend contract:
  // GET /universes/{artist_id} -> FLAT payload { status:
  // "queued"|"building"|"scoring"|"done"|"failed", playlist_id,
  // playlist_url, track_count, added_count, updated_at, tracks? }.
  // There is no nested "result" object: on "done" the payload itself
  // is the result renderResult() consumes (same shape as the mock
  // fixture's build_result).
  //
  // stage_text is not sent by the backend, so the LCD stage is
  // derived from the status value instead (stageForStatus below);
  // the guarded stage_text read stays in case it ever appears.
  //
  // Failure: a "failed" status rejects at once. Transport-level
  // failures (non-OK HTTP, network errors, malformed payloads) are
  // tolerated up to POLL_MAX_ERRORS in a row — an early 404 can just
  // mean the run record isn't visible yet — then reject. Either way
  // startBuild's catch shows the loading failure state; without
  // this, a failed build would poll forever. Terminal errors are
  // tagged so outer poll frames rethrow instead of retrying them
  // all over again.
  var POLL_INTERVAL_MS = 2000;
  var POLL_MAX_ERRORS = 3;

  function pollBuild(artistId, errors) {
    errors = errors || 0;
    return fetch(CFG.api_base_url + "/universes/" + encodeURIComponent(artistId))
      .then(function (r) {
        if (!r.ok) throw new Error("poll HTTP " + r.status);
        return r.json();
      })
      .then(function (s) {
        if (s.status === "failed") {
          var e = new Error("build failed");
          e.buildFailed = true;
          throw e;
        }
        if (!s.status) throw new Error("poll: unexpected payload");
        if (s.stage_text) setLoadingStage(s.stage_text);
        else {
          var stage = stageForStatus(s);
          if (stage) setLoadingStage(stage);
        }
        if (s.status === "done") return s;
        return new Promise(function (res) { setTimeout(res, POLL_INTERVAL_MS); })
          .then(function () { return pollBuild(artistId, 0); });
      })
      .catch(function (err) {
        if (err.buildFailed || err.pollExhausted) throw err;
        if (errors + 1 >= POLL_MAX_ERRORS) {
          err.pollExhausted = true;
          throw err;
        }
        return new Promise(function (res) { setTimeout(res, POLL_INTERVAL_MS); })
          .then(function () { return pollBuild(artistId, errors + 1); });
      });
  }

  // LCD stage text per backend status, mirroring the mock mode's
  // timed sequence. While "building", a pool/candidate count in the
  // payload (the field name varies by backend version) takes the
  // pool stage, as in the mock sequence.
  function stageForStatus(s) {
    var pool = s.pool_size || s.candidate_count || s.pool_count;
    switch (s.status) {
      case "queued": return "resolving artist…";
      case "building":
        return pool ? "candidate pool: " + fmtFull(pool) + " tracks"
                    : "digging through credits…";
      case "scoring": return "scoring with jev…";
      case "done": return "pressing the playlist…";
      default: return null;
    }
  }

  // Spotify link for a metadata item: prefer the URL the backend
  // supplies (spotify_url, from the API's external_urls); fall back
  // to constructing it from the Spotify ID, so links work before a
  // backend that sends spotify_url is deployed.
  function spotifyItemUrl(kind, item) {
    if (!item) return null;
    if (item.spotify_url) return item.spotify_url;
    if (item.id) return "https://open.spotify.com/" + kind + "/" + item.id;
    return null;
  }

  // ---------------------------------------------------------------- picker
  var searchInput = $("artist-search");
  var picker = $("picker");
  var debounce = null;
  var currentArtists = [];
  // The highlighted ("hot") row, as an index into currentArtists.
  // renderPicker owns it: every render resets it to the first row,
  // mouseenter and the arrow keys move it through setHot() — the one
  // place the .is-hot class, aria-selected and the input's
  // aria-activedescendant change. Enter and the dig button pick the
  // hot artist, so keyboard, mouse and button all agree.
  var hotIndex = -1;

  function setHot(i, scroll) {
    var rows = picker.querySelectorAll(".picker__row");
    if (!rows.length) {
      hotIndex = -1;
      searchInput.removeAttribute("aria-activedescendant");
      return;
    }
    hotIndex = ((i % rows.length) + rows.length) % rows.length; // wraps both ends
    rows.forEach(function (r, j) {
      var hot = j === hotIndex;
      r.classList.toggle("is-hot", hot);
      r.setAttribute("aria-selected", hot ? "true" : "false");
    });
    searchInput.setAttribute("aria-activedescendant", rows[hotIndex].id);
    // Keyboard only: the mouse is already looking at its row.
    if (scroll) rows[hotIndex].scrollIntoView({ block: "nearest" });
  }

  function hotArtist() {
    return (hotIndex >= 0 && hotIndex < currentArtists.length)
      ? currentArtists[hotIndex] : null;
  }

  function fmt(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k" : "" + n; }
  function fmtFull(n) { return n.toLocaleString("en-US"); }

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
      // Artists with no Spotify image get the note mark instead of
      // a broken src="null" image.
      var img = a.image_url
        ? '<img class="picker__img" alt="" src="' + a.image_url + '">'
        : '<svg class="picker__img picker__img--placeholder" viewBox="0 0 64 64" aria-hidden="true"><use href="#note-mark-art"/></svg>';
      // No stats line: on the Personal tier the API reports
      // zeroed stats for every artist, so the row is image + name.
      // Plus a Spotify icon link to the artist on Spotify
      // (attribution: metadata links back to the applicable item).
      var aUrl = spotifyItemUrl("artist", a);
      li.innerHTML = img + '<span class="picker__name"></span>' +
        (aUrl
          ? '<a class="picker__spotify" target="_blank" rel="noopener">' +
              '<img src="assets/spotify-icon-black.png" alt="" width="24" height="24"></a>'
          : "");
      li.querySelector(".picker__name").textContent = a.name;
      var aLink = li.querySelector(".picker__spotify");
      if (aLink) {
        aLink.href = aUrl;
        aLink.setAttribute("aria-label", a.name + " on Spotify");
        // The row itself starts a build; the Spotify link must not.
        aLink.addEventListener("click", function (e) { e.stopPropagation(); });
      }
      li.addEventListener("click", function () { pickArtist(a); });
      li.addEventListener("mouseenter", function () { setHot(i); });
      picker.appendChild(li);
    });
    setHot(0); // every render starts with the first row hot
    picker.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
  }

  // Search discipline: one request per typing pause (debounced),
  // and only the newest query may render. Each run bumps the
  // request token and aborts the previous fetch, so a slow earlier
  // response can never overwrite newer results. Existing results
  // stay on screen while a query is in flight — they are replaced
  // when the response lands, never cleared up front. Mock mode
  // resolves synchronously, but flows through the same token check.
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
        if (seq !== searchSeq) return; // superseded by a newer query
        renderPicker(res.artists || []);
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
        // A failed search keeps the results already on screen.
      });
  }

  searchInput.addEventListener("input", function () {
    clearTimeout(debounce);
    var q = searchInput.value;
    debounce = setTimeout(function () { runSearch(q); }, SEARCH_DEBOUNCE_MS);
  });
  searchInput.addEventListener("keydown", function (e) {
    // Arrow keys move the hot row (focus stays in the input; the
    // rows are reached through aria-activedescendant). preventDefault
    // keeps the text cursor from jumping to the start/end of the query.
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
  var loadTimers = [];
  var pendingResult = null;
  var pendingArtist = null;
  var loadingDone = false;

  function setLoadingStage(text) { $("loading-lcd").textContent = text; }

  function clearLoadTimers() { loadTimers.forEach(clearTimeout); loadTimers = []; }

  function finishLoading() {
    if (loadingDone || !pendingResult) return;
    loadingDone = true;
    clearLoadTimers();
    renderResult(pendingArtist, pendingResult);
    showView("result");
  }

  // Failure state: settle the loading view (loadingDone also blocks
  // a late finishLoading), stop the spinner theatre, and show the
  // message + way back. Reached from startBuild's catch when
  // pollBuild rejects — a "failed" status, persistent poll errors,
  // or a failed POST.
  function failLoading() {
    if (loadingDone) return;
    loadingDone = true;
    clearLoadTimers();
    $("loader").hidden = true;
    $("loading-skip").hidden = true;
    $("loading-lcd").hidden = true;
    $("loading-failed").hidden = false;
  }

  // Restore the loading view's normal furniture for the next build.
  function resetLoading() {
    $("loader").hidden = false;
    $("loading-skip").hidden = false;
    $("loading-lcd").hidden = false;
    $("loading-failed").hidden = true;
  }

  $("loading-back").addEventListener("click", function (e) {
    e.stopPropagation(); // not a "tap to skip" — that handler sits on the view
    showView("landing");
  });

  function startBuild(artist) {
    pendingArtist = artist;
    pendingResult = null;
    loadingDone = false;
    cancelSearch(); // a late search response must not reopen the picker
    renderPicker([]);
    showView("loading");
    resetLoading();

    if (CFG.mock_mode) {
      // Timed stage sequence (~7.5s), numbers from the fixture.
      var pool = FIX.build_result.pool_size || 8000;
      var stages = [
        [0,    "resolving artist…"],
        [1400, "digging through credits…"],
        [3000, "candidate pool: " + fmtFull(pool) + " tracks"],
        [4700, "scoring with jev…"],
        [6300, "pressing the playlist…"]
      ];
      stages.forEach(function (s) {
        loadTimers.push(setTimeout(function () { setLoadingStage(s[1]); }, s[0]));
      });
      apiBuild(artist.id).then(function (result) {
        pendingResult = result;
        loadTimers.push(setTimeout(finishLoading, 7600));
      });
    } else {
      setLoadingStage("resolving artist…");
      apiBuild(artist.id).then(function (result) {
        pendingResult = result;
        finishLoading();
      }).catch(function () { failLoading(); });
    }
  }

  views.loading.addEventListener("click", function () {
    // Skippable: in mock mode jump the queue; result arrives when ready.
    if (pendingResult) finishLoading();
    else loadTimers.push(setTimeout(finishLoading, 50));
  });

  function pickArtist(artist) { startBuild(artist); }

  // ---------------------------------------------------------------- result
  // Track slots: fixed positions/sizes (styles.css .slot-*). Tracks
  // are assigned to slots in a mixed-up (non-rank) order. Each slot
  // is a unit — title above, full square artwork centred, artist
  // below with a Spotify icon link — per Sam's design and Spotify's
  // artwork rules: art kept in its original form (never cropped,
  // never overlaid), units never overlap the artwork.
  var SLOT_ORDER = [10, 1, 40, 5, 100, 20, 80, 60]; // rank placed in slot i
  var SLOT_SIZES = [150, 185, 140, 165, 120, 150, 130, 145]; // px, loosely by relevance

  function renderResult(artist, result) {
    $("hero-embed").src = "https://open.spotify.com/embed/playlist/" + result.playlist_id;
    $("hero-link").href = result.playlist_url;

    var byRank = {};
    (result.tracks || []).forEach(function (t) { byRank[t.rank] = t; });

    var mosaic = $("mosaic");
    mosaic.innerHTML = "";
    SLOT_ORDER.forEach(function (rank, i) {
      var t = byRank[rank];
      if (!t) return;
      var tUrl = spotifyItemUrl("track", t);
      var slot = document.createElement("div");
      slot.className = "track-slot slot-" + i;
      var size = SLOT_SIZES[i];
      slot.style.width = size + "px";
      slot.innerHTML =
        '<span class="track-title"><b></b></span>' +
        '<a class="track-art" target="_blank" rel="noopener">' +
          '<img alt="" style="width:' + size + "px;height:" + size + 'px"></a>' +
        '<span class="track-meta"><span class="track-artist"></span>' +
          '<a class="track-spotify" target="_blank" rel="noopener">' +
            '<img src="assets/spotify-icon-white.png" alt="" width="24" height="24"></a></span>';
      var titleEl = slot.querySelector(".track-title");
      var titleB = slot.querySelector(".track-title b");
      var artistEl = slot.querySelector(".track-artist");
      titleB.textContent = t.title;
      artistEl.textContent = t.artist;
      // Full metadata stays viewable (title attr) even where the
      // visible text wraps/clamps in a narrow slot.
      titleEl.title = t.title;
      artistEl.title = t.artist;
      slot.querySelector(".track-art img").src = t.image_url;
      if (tUrl) {
        slot.querySelector(".track-art").href = tUrl;
        var iconLink = slot.querySelector(".track-spotify");
        iconLink.href = tUrl;
        iconLink.setAttribute("aria-label", t.title + " by " + t.artist + " on Spotify");
      }
      // The artwork itself is the Spotify link now, so the LCD
      // interaction moves to the title / artist text.
      var setLcd = function () {
        $("result-lcd").textContent = t.title + " — " + t.artist;
      };
      titleEl.addEventListener("click", setLcd);
      artistEl.addEventListener("click", setLcd);
      mosaic.appendChild(slot);
    });

    $("result-lcd").textContent =
      artist.name.toLowerCase() + " is so niche · " + result.track_count + " tracks";
  }

  $("play-again").addEventListener("click", function () {
    searchInput.value = "";
    renderPicker([]);
    showView("landing");
  });

  // ---------------------------------------------------------------- recent picks
  function renderRecent() {
    var grid = $("recent-grid");
    CFG.recent_pick_playlist_ids.forEach(function (id, i) {
      var card = document.createElement("div");
      card.className = "pick";
      var title = document.createElement("p");
      title.className = "pick__title";
      title.textContent = CFG.recent_pick_titles[i] || "";
      var iframe = document.createElement("iframe");
      iframe.title = title.textContent + " on Spotify";
      iframe.height = "152";
      iframe.loading = "lazy";
      iframe.setAttribute("allow", "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture");
      iframe.src = "https://open.spotify.com/embed/playlist/" + id;
      card.appendChild(title);
      card.appendChild(iframe);
      grid.appendChild(card);
    });
  }

  // ---------------------------------------------------------------- boot
  applyTheme();
  renderRecent();
  showView("landing");
})();
