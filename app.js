// imsoniche — app logic. Vanilla JS, no build step.
//
// Views: landing -> loading -> result, switched by showView().
// Data: fixtures.js in mock mode, the list-mode backend in live
// mode (contracts in README.md). The flow is the backend's shape:
// search returns artist candidates, the visitor picks one (the
// pick is the identity decision), POST /lists starts the build,
// and GET /lists/{job_id} is polled every 500 ms — flat, per the
// product spec — until the job is done. The result is the list
// itself; sharing is a text blob built here, in the browser.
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

  // The discovery leg: Deezer candidates (name + fan count only —
  // no cross-source IDs). Mock mode has no second leg.
  function apiSearchDeezer(query, signal) {
    if (CFG.mock_mode) return Promise.resolve({ candidates: [] });
    return fetch(CFG.api_base_url + "/search/deezer?q=" + encodeURIComponent(query), { signal: signal })
      .then(function (r) { return r.json(); });
  }

  // Start a build for the picked candidate. The POST body is the
  // candidate bundle itself — the pick, with every per-source ID
  // the search returned — and the response is the job handle.
  function apiCreateList(candidate) {
    if (CFG.mock_mode) return Promise.resolve({ job_id: "mock" });
    return fetch(CFG.api_base_url + "/lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        qid: candidate.qid, mbid: candidate.mbid,
        spotify_id: candidate.spotify_id, name: candidate.name,
        deezer_id: candidate.deezer_id, nb_fan: candidate.nb_fan,
  nb_album: candidate.nb_album
      })
    }).then(function (r) {
      if (!r.ok) throw new Error("create HTTP " + r.status);
      return r.json();
    });
  }

  function apiGetList(jobId) {
    if (CFG.mock_mode) return Promise.resolve(FIX.build_result);
    return fetch(CFG.api_base_url + "/lists/" + encodeURIComponent(jobId))
      .then(function (r) {
        if (!r.ok) throw new Error("poll HTTP " + r.status);
        return r.json();
      });
  }

  // Status polling at a flat 500 ms (the product spec: no adaptive
  // backoff). Each payload carries the job's stage and the finished
  // stages' timings, which the loading view shows as they land —
  // the wait is the demo. A "failed" status rejects with the
  // payload's error; transport failures are tolerated a few times
  // in a row (an early 404 can mean the job record isn't visible
  // yet), then reject.
  var POLL_INTERVAL_MS = 500;
  var POLL_MAX_ERRORS = 3;

  function pollBuild(jobId, errors) {
    errors = errors || 0;
    return apiGetList(jobId)
      .then(function (s) {
        if (s.status === "failed") {
          var e = new Error(s.error || "build failed");
          e.buildFailed = true;
          throw e;
        }
        if (!s.status) throw new Error("poll: unexpected payload");
        renderStage(s);
        if (s.status === "done") return s;
        return new Promise(function (res) { setTimeout(res, POLL_INTERVAL_MS); })
          .then(function () { return pollBuild(jobId, 0); });
      })
      .catch(function (err) {
        if (err.buildFailed || err.pollExhausted) throw err;
        if (errors + 1 >= POLL_MAX_ERRORS) {
          err.pollExhausted = true;
          throw err;
        }
        return new Promise(function (res) { setTimeout(res, POLL_INTERVAL_MS); })
          .then(function () { return pollBuild(jobId, errors + 1); });
      });
  }

  function apiBuild(candidate) {
    return apiCreateList(candidate).then(function (created) {
      return pollBuild(created.job_id);
    });
  }

  // ------------------------------------------------------------- loading stage display
  var STAGE_LABELS = {
    "gathering ties": "gathering ties…",
    "building pool": "building the pool…",
    "scoring": "scoring with jev…",
    "done": "done"
  };

  function renderStage(s) {
    if (s.status === "queued") setLoadingStage("resolving artist…");
    else if (s.stage && STAGE_LABELS[s.stage]) setLoadingStage(STAGE_LABELS[s.stage]);
    var timings = s.stage_timings || {};
    var parts = Object.keys(timings).map(function (stage) {
      return stage + " " + timings[stage].toFixed(1) + "s";
    });
    $("loading-stages").textContent = parts.join("  ·  ");
    renderLog(s.log);
  }

  // The build's rolling event log, terminal-style: the last 5
  // lines of the payload's log, newest at the bottom, older lines
  // pushed out as new ones arrive (the CSS fades the older ones).
  // An absent log (an older job) renders nothing.
  function renderLog(lines) {
    var box = $("loading-log");
    box.innerHTML = "";
    (lines || []).slice(-5).forEach(function (line) {
      var div = document.createElement("div");
      div.className = "loading-log__line";
      div.textContent = line;
      box.appendChild(div);
    });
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

  // The disambiguation line under a candidate's name: description
  // and life dates — the evidence the pick is made on. Same-name
  // artists are the normal case, so this line is the point of the
  // picker.
  function candidateMeta(a) {
    var life = "";
    if (a.born) life = a.died ? a.born + "–" + a.died : "b. " + a.born;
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
      // Candidates carry no image; the note mark stands in.
      var img = '<svg class="picker__img picker__img--placeholder" viewBox="0 0 64 64" aria-hidden="true"><use href="#note-mark-art"/></svg>';
      var aUrl = a.spotify_id ? "https://open.spotify.com/artist/" + a.spotify_id : null;
      li.innerHTML = img +
        '<span class="picker__text"><span class="picker__name"></span>' +
        '<span class="picker__meta"></span></span>' +
        (aUrl
          ? '<a class="picker__spotify" target="_blank" rel="noopener">' +
              '<img src="assets/spotify-icon-black.png" alt="" width="24" height="24"></a>'
          : "");
      li.querySelector(".picker__name").textContent = a.name;
      li.querySelector(".picker__meta").textContent = candidateMeta(a);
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

  // Search discipline: one run per typing pause (debounced), and
  // only the newest query may render. Each run bumps the request
  // token and aborts the previous fetches, so a slow earlier
  // response can never overwrite newer results. Existing results
  // stay on screen while a query is in flight — they are replaced
  // when a response lands, never cleared up front. Mock mode
  // resolves synchronously, but flows through the same token check.
  //
  // A run fires TWO legs in parallel: the ID-verified list
  // (/search) and the discovery leg (/search/deezer). The
  // ID-verified list renders the moment it lands; when the
  // discovery leg lands and the picker is still showing this
  // query's results, the picker re-renders merged (see
  // mergeSearchResults). A failed discovery leg changes nothing —
  // the first list stands, with no error state. A failed
  // ID-verified leg shows the snag status, and a late discovery
  // response does not resurrect the run.
  var SEARCH_DEBOUNCE_MS = 150;
  var searchSeq = 0;
  var searchAbort = null;

  function cancelSearch() {
    searchSeq++;
    if (searchAbort) { searchAbort.abort(); searchAbort = null; }
  }

  // Names as the merge compares them: case-folded, diacritics
  // stripped, whitespace collapsed — "Nilüfer Yanya" from one leg
  // is "Nilufer Yanya" from the other.
  function normalizeName(s) {
    return (s || "").toLowerCase().normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  }

  // The merged picker list: the discovery leg's candidates in
  // its own order first, then the ID-verified candidates it did
  // not cover, in their order. The legs share artists: a
  // discovery row and an ID-verified row with the same normalized
  // name are the same artist, and the row kept is the ID-verified
  // one — it carries the IDs, description and years — placed at
  // the discovery row's position. Matching consumes one
  // ID-verified row per discovery row, so two distinct same-name
  // artists (the two Steve Lacys) both survive: one takes the
  // discovery position, the other stays in the tail.
  function mergeSearchResults(wdArtists, dzArtists) {
    if (!dzArtists) return wdArtists;
    var wdByName = {};
    wdArtists.forEach(function (c, i) {
      var k = normalizeName(c.name);
      (wdByName[k] = wdByName[k] || []).push(i);
    });
    var consumed = {};
    var out = [];
    dzArtists.forEach(function (d) {
      var queue = wdByName[normalizeName(d.name)];
      if (queue && queue.length) {
        var i = queue.shift();
        consumed[i] = true;
        out.push(wdArtists[i]);
      } else {
        out.push(d);
      }
    });
    wdArtists.forEach(function (c, i) {
      if (!consumed[i]) out.push(c);
    });
    return out;
  }

  // A non-result row in the picker: the search state. A live search
  // can take seconds, and silence reads as broken — so the picker
  // says what it's doing, and says so again if the ID-verified
  // leg fails. Not an option: no hot row, no pick.
  function renderSearchStatus(text) {
    currentArtists = [];
    hotIndex = -1;
    searchInput.removeAttribute("aria-activedescendant");
    picker.innerHTML = "";
    var li = document.createElement("li");
    li.className = "picker__row picker__row--status";
    li.setAttribute("role", "option");
    li.setAttribute("aria-disabled", "true");
    li.setAttribute("aria-selected", "false");
    li.textContent = text;
    picker.appendChild(li);
    picker.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
  }

  function runSearch(q) {
    cancelSearch();
    if (!q.trim()) { renderPicker([]); return; }
    var seq = searchSeq;
    renderSearchStatus("searching…");
    var ctrl = ("AbortController" in window) ? new AbortController() : null;
    searchAbort = ctrl;
    var signal = ctrl ? ctrl.signal : undefined;
    var wdArtists = null;   // the ID-verified leg, once landed
    var dzArtists = null;   // the discovery leg, once landed
    var wdFailed = false;
    apiSearch(q, signal)
      .then(function (res) {
        if (seq !== searchSeq) return; // superseded by a newer query
        wdArtists = res.candidates || [];
        renderPicker(mergeSearchResults(wdArtists, dzArtists));
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
        if (seq !== searchSeq) return; // superseded by a newer query
        wdFailed = true;
        renderSearchStatus("search hit a snag — try again");
      });
    apiSearchDeezer(q, signal)
      .then(function (res) {
        if (seq !== searchSeq) return; // superseded, or the pick was made
        dzArtists = res.candidates || [];
        if (wdArtists !== null && !wdFailed) {
          renderPicker(mergeSearchResults(wdArtists, dzArtists));
        }
      })
      .catch(function () {
        // A silent leg: no state, no message — the ID-verified
        // list stands as it is.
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
  // message + way back. The message is the job's error when the
  // payload carried one, the generic line otherwise.
  function failLoading(err) {
    if (loadingDone) return;
    loadingDone = true;
    clearLoadTimers();
    $("loader").hidden = true;
    $("loading-lcd").hidden = true;
    $("loading-stages").hidden = true;
    $("loading-log").hidden = true;
    if (err && err.buildFailed && err.message) {
      $("loading-failed-msg").textContent = err.message;
    }
    $("loading-failed").hidden = false;
  }

  // Restore the loading view's normal furniture for the next build.
  function resetLoading() {
    $("loader").hidden = false;
    $("loading-lcd").hidden = false;
    $("loading-stages").hidden = false;
    $("loading-stages").textContent = "";
    $("loading-log").hidden = false;
    $("loading-log").innerHTML = "";
    $("loading-failed").hidden = true;
    $("loading-failed-msg").textContent = "that one didn't come together — try again later";
  }

  $("loading-back").addEventListener("click", function () {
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
      // Timed stage sequence over the fixture's own stage names
      // and timings, then the result.
      var timings = FIX.build_result.stage_timings || {};
      var stages = Object.keys(timings);
      var at = 0;
      setLoadingStage("resolving artist…");
      stages.forEach(function (stage, i) {
        if (stage === "done") return;
        loadTimers.push(setTimeout(function () {
          setLoadingStage(STAGE_LABELS[stage] || stage + "…");
          var done = stages.slice(0, i + 1).filter(function (s) { return s !== "done"; });
          $("loading-stages").textContent = done.map(function (s) {
            return s + " " + timings[s].toFixed(1) + "s";
          }).join("  ·  ");
        }, at));
        at += 1400;
      });
      apiBuild(artist).then(function (result) {
        pendingResult = result;
        loadTimers.push(setTimeout(finishLoading, at + 400));
      });
    } else {
      setLoadingStage("resolving artist…");
      apiBuild(artist).then(function (result) {
        pendingResult = result;
        finishLoading();
      }).catch(function (err) { failLoading(err); });
    }
  }

  function pickArtist(artist) { startBuild(artist); }

  // ---------------------------------------------------------------- result
  function scoreLine(scores) {
    var parts = [
      "score " + scores.final.toFixed(2),
      "related " + scores.related.toFixed(2),
      "new " + scores.new.toFixed(2),
      "significance " + scores.significance.toFixed(2)
    ];
    if (scores.override) parts.push("popularity penalty waived — significant");
    else if (scores.popularity_penalty > 0) {
      parts.push("popularity −" + Math.round(scores.popularity_penalty * 100) + "%");
    }
    return parts.join(" · ");
  }

  function tieLine(ties) {
    if (!ties || !ties.length) return "";
    var t = ties[0];
    var types = (t.link_types || []).join(", ");
    return "via " + t.person_name + (types ? " — " + types : "");
  }

  function renderResult(artist, result) {
    var tracks = result.tracks || [];
    var seedName = (result.seed && result.seed.name) || artist.name;
    $("result-lcd").textContent =
      seedName.toLowerCase() + " is so niche · " + tracks.length + " tracks";

    var list = $("track-list");
    list.innerHTML = "";
    tracks.forEach(function (t) {
      var li = document.createElement("li");
      li.className = "track-row";
      var title = document.createElement("a");
      title.className = "track-title";
      title.href = t.spotify_url;
      title.target = "_blank";
      title.rel = "noopener";
      title.textContent = t.title;
      var artistSpan = document.createElement("span");
      artistSpan.className = "track-artist";
      artistSpan.textContent = t.artist;
      var head = document.createElement("div");
      head.appendChild(title);
      head.appendChild(artistSpan);
      var scores = document.createElement("div");
      scores.className = "track-scores";
      scores.textContent = scoreLine(t.scores);
      var main = document.createElement("div");
      main.className = "track-main";
      main.appendChild(head);
      main.appendChild(scores);
      var ties = tieLine(t.ties);
      if (ties) {
        var tieEl = document.createElement("div");
        tieEl.className = "track-ties";
        tieEl.textContent = ties;
        main.appendChild(tieEl);
      }
      var rank = document.createElement("span");
      rank.className = "track-rank";
      rank.textContent = t.rank;
      li.appendChild(rank);
      li.appendChild(main);
      list.appendChild(li);
    });

    currentResult = result;
  }

  // ------------------------------------------------------------- sharing
  // The shareable artefact is a text blob built here from the list
  // on screen — nothing is stored server-side for sharing.
  var currentResult = null;

  function shareText(result) {
    var seedName = (result.seed && result.seed.name) || "";
    var lines = [seedName + " is so niche — a scored list from imsoniche", ""];
    (result.tracks || []).forEach(function (t) {
      lines.push(t.rank + ". " + t.title + " — " + t.artist);
      lines.push("   " + t.spotify_url);
    });
    return lines.join("\n");
  }

  $("share-list").addEventListener("click", function () {
    if (!currentResult) return;
    var text = shareText(currentResult);
    var btn = $("share-list");
    function copied() {
      var old = btn.textContent;
      btn.textContent = "copied — paste it anywhere";
      setTimeout(function () { btn.textContent = old; }, 2200);
    }
    if (navigator.share) {
      navigator.share({ title: "imsoniche", text: text }).catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(copied, function () {});
    }
  });

  $("explore-another").addEventListener("click", function () {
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
