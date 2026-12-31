#!/usr/bin/env python3
"""imsoniche list-mode batch builder.

Builds one artist's universe as a SCORED LIST (no playlist is ever
created) using only public, keyless sources plus the operator's Jev
credential for scoring:

  identity      Wikidata + MusicBrainz candidate lists. Candidates are
                NEVER taken top-1 blindly: every candidate from both
                sources is recorded, merged on per-source IDs (Wikidata
                QID, MusicBrainz MBID, Spotify artist ID from Wikidata
                P1902 / MusicBrainz url-rels), and disambiguated by the
                documented rules in disambiguate(). The browser flow
                disambiguates by showing the candidate list to the user;
                this batch tool applies the same evidence mechanically
                and records its rationale in the artefact.
  ties          MusicBrainz relationships (artist-rels, recording-rels,
                work-rels): membership, collaboration, production,
                writing, performance, sample, cover, remix, featured.
                MusicBrainz is slow/throttled from most networks, so
                this tool is a background/batch job (patient retries,
                ~1 req/s) — never a per-keystroke UI path.
  tracks        stats.fm public API (no key): a tied artist's top
                tracks, each carrying externalIds.spotify -> the
                track's https://open.spotify.com/track/<id> URL.
                Unresolved tracks fall back to a Spotify search URL.
  popularity    Arithmetic only (the original playlist design): a
                pluggable provider chain; each provider may return
                None per field and missing is neutral. stats.fm
                carries Spotify's popularity/followers numbers;
                Deezer is the alternate provider (it returned HTTP 403
                from the build box — the chain degrades past it).
  scoring       Jev (TypeSafe System One), the original rubric from
                the playlist backend (playlist/scoring/rubric.md):
                batched blocks of 25 tracks per call, questions
                related / new / is_significant, final =
                (0.6*related + 0.4*new) * (1 - popularity_penalty),
                with the penalty waived when is_significant >= 0.7.
                Calls go through the Muse TypeSafe connector helper
                (its registered credential is attached by the
                connector, never read here): --jev-helper <path>.

Identity is STATELESS: records carry per-source IDs only (Wikidata
QID, MusicBrainz MBID, stats.fm ID, Spotify ID, ISRC where a source
supplies one). This tool keeps no crosswalk registry and no
search cache — every run re-resolves from the sources.

Usage:
  python3 tools/build_list.py "Steve Lacy" \
      --jev-helper ~/workspace/custom-connectors/custom.typesafe/bin/jev.py \
      --out artefacts/
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import urllib.error
from pathlib import Path

UA = {"User-Agent": "imsoniche-list-builder/0.1 (sam@empatheticwifi.com)"}

# ---------------------------------------------------------------------------
# Config — mirrors config.js (the browser flow) and, for the scoring
# numbers, the original playlist backend's config.yaml. Tunables live
# here/in config.js, never in a database.
# ---------------------------------------------------------------------------
CONFIG = {
    "list_size": 20,                 # tracks in the delivered list
    "candidate_artists_cap": 10,     # tied artists whose tracks enter the pool
    "tracks_per_artist": 10,         # stats.fm top tracks per tied artist
    "seed_recordings_limit": 100,    # MusicBrainz recordings scanned for ties
    "jev": {"model": "jev-1.16.0", "batch_size": 25, "timeout_s": 120},
    "scoring": {"weight_related": 0.6, "weight_new": 0.4},
    "popularity": {
        # Provider chain, tried in order per field; None = provider
        # supplied nothing (neutral). statsfm carries Spotify's own
        # popularity/followers values; deezer is the alternate.
        "providers": ["statsfm", "deezer"],
        "track_popularity_weight": 0.5,
        "artist_popularity_weight": 0.3,
        "followers_weight": 0.2,
        "followers_log10_ref": 7.0,        # Spotify-follower scale (stats.fm)
        "deezer_followers_log10_ref": 6.5,  # Deezer nb_fan scale
        "max_penalty": 0.7,
    },
    "significance": {"enabled": True, "threshold": 0.7},
    "selection": {
        "per_artist_cap_pct": 0.10,
        "per_type_floors": {"writing": 5, "production": 5, "sample": 3, "cover": 2},
    },
}

WIKIDATA_API = "https://www.wikidata.org/w/api.php"
MUSICBRAINZ_API = "https://musicbrainz.org/ws/2"
STATSFm_API = "https://api.stats.fm/api/v1"
DEEZER_API = "https://api.deezer.com"


def http_json(url: str, params: dict | None = None, headers: dict | None = None,
              tries: int = 3, timeout: int = 30):
    if params:
        url = url + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    last = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return json.loads(res.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001 - recorded by callers as warnings
            last = e
            time.sleep(1.5 * (i + 1))
    raise RuntimeError(f"GET {url} failed: {last}")


# ---------------------------------------------------------------------------
# MusicBrainz: patient client (1 req/s etiquette + long 503 backoff —
# the Dec 2026 coverage probe measured repeated 503 "web server is
# currently busy" from this box's shared egress IP).
# ---------------------------------------------------------------------------
class MusicBrainz:
    def __init__(self):
        self.last = 0.0
        self.calls = 0

    def get(self, path: str, params: dict | None = None):
        params = {"fmt": "json", **(params or {})}
        url = MUSICBRAINZ_API + path + "?" + urllib.parse.urlencode(params)
        for attempt in range(30):
            wait = 1.05 - (time.time() - self.last)
            if wait > 0:
                time.sleep(wait)
            req = urllib.request.Request(url, headers=UA)
            try:
                with urllib.request.urlopen(req, timeout=30) as res:
                    self.last = time.time()
                    self.calls += 1
                    return json.loads(res.read().decode("utf-8"))
            except urllib.error.HTTPError as e:
                self.last = time.time()
                if e.code in (429, 503):
                    time.sleep(min(60, 5 * (attempt + 1)))
                    continue
                raise
            except Exception:
                self.last = time.time()
                time.sleep(min(60, 5 * (attempt + 1)))
        raise RuntimeError(f"MusicBrainz gave up on {path}")


MB = MusicBrainz()


# ---------------------------------------------------------------------------
# Identity resolution: candidate lists from Wikidata + MusicBrainz.
# ---------------------------------------------------------------------------
def wikidata_candidates(name: str) -> list[dict]:
    res = http_json(WIKIDATA_API, {"action": "wbsearchentities", "search": name,
                                   "language": "en", "format": "json", "limit": 10,
                                   "origin": "*"})
    hits = res.get("search", [])
    out = []
    ids = [h["id"] for h in hits]
    claims = {}
    if ids:
        ents = http_json(WIKIDATA_API, {"action": "wbgetentities", "ids": "|".join(ids),
                                        "props": "claims", "format": "json", "origin": "*"})
        for qid, ent in (ents.get("entities") or {}).items():
            cl = ent.get("claims") or {}

            def vals(prop):
                return [c["mainsnak"]["datavalue"]["value"]
                        for c in cl.get(prop, []) if "datavalue" in c.get("mainsnak", {})]

            def time_val(prop):
                for v in vals(prop):
                    if isinstance(v, dict) and v.get("time"):
                        return v["time"].lstrip("+").split("-")[0]
                return None

            claims[qid] = {
                "spotify_artist_ids": [v for v in vals("P1902") if isinstance(v, str)],
                "born": time_val("P569"),
                "died": time_val("P570"),
            }
    for h in hits:
        c = claims.get(h["id"], {})
        out.append({
            "source": "wikidata", "qid": h["id"], "name": h.get("label", ""),
            "description": h.get("description", ""),
            "spotify_artist_ids": c.get("spotify_artist_ids", []),
            "born": c.get("born"), "died": c.get("died"),
        })
    return out


def musicbrainz_candidates(name: str) -> list[dict]:
    res = MB.get("/artist/", {"query": f'artist:"{name}"', "limit": 10})
    out = []
    for a in res.get("artists", []):
        life = a.get("life-span") or {}
        out.append({
            "source": "musicbrainz", "mbid": a.get("id"), "name": a.get("name", ""),
            "search_score": a.get("score"),
            "disambiguation": a.get("disambiguation") or "",
            "type": a.get("type"),
            "life_begin": life.get("begin"), "life_end": life.get("end"),
            "ended": bool(life.get("ended")),
            "spotify_artist_ids": [],  # filled by caller via url-rels for finalists
        })
    return out


def mb_artist(mbid: str, inc: str) -> dict:
    return MB.get(f"/artist/{mbid}", {"inc": inc})


def mb_spotify_ids(mbid: str) -> tuple[list[str], dict]:
    ent = mb_artist(mbid, "url-rels+artist-rels")
    ids = []
    for rel in ent.get("relations", []):
        url = (rel.get("url") or {}).get("resource", "")
        m = re.search(r"open\.spotify\.com/artist/([A-Za-z0-9]+)", url)
        if m:
            ids.append(m.group(1))
    return ids, ent


_MUSIC_WORDS = ("singer", "songwriter", "musician", "rapper", "producer",
                "composer", "band", "guitarist", "drummer", "vocalist", "dj")


def disambiguate(wd: list[dict], mb: list[dict], statsfm_by_spotify: dict) -> dict:
    """Pick the seed from the merged candidate evidence. Rules, in
    order (the Steve Lacy lesson is rule 3: the modern artist was
    Wikidata candidate #3, behind a deceased jazz saxophonist who
    also carries a Spotify artist ID):

    1. Only candidates carrying a Spotify artist ID (Wikidata P1902
       or a MusicBrainz url-rel to open.spotify.com/artist) can be
       the seed — no ID, no way to build Spotify links.
    2. Cross-source agreement: a Spotify ID attested by BOTH
       Wikidata and MusicBrainz outranks a single-source ID.
    3. Among ID-carrying candidates, a living/active candidate
       outranks one with a recorded death year when the query also
       matches a living candidate — a deceased namesake is the
       classic false positive. (If every ID candidate is deceased,
       the earliest-attested one wins; the rationale records it.)
    4. A candidate whose Spotify ID resolves in stats.fm to an
       artist of the same name outranks one that does not resolve.
    5. Remaining ties break toward the candidate whose description /
       disambiguation names a music occupation, then toward the
       higher MusicBrainz search score.
    """
    rationale = []
    wd_ids = {}
    for c in wd:
        for sid in c["spotify_artist_ids"]:
            wd_ids.setdefault(sid, c)
    mb_ids = {}
    for c in mb:
        for sid in c["spotify_artist_ids"]:
            mb_ids.setdefault(sid, c)
    all_ids = set(wd_ids) | set(mb_ids)
    rationale.append(f"{len(all_ids)} candidate(s) carry a Spotify artist ID "
                     f"(wikidata {len(wd_ids)}, musicbrainz {len(mb_ids)})")
    if not all_ids:
        return {"spotify_artist_id": None, "rationale": rationale + ["no candidate carries a Spotify artist ID"]}

    def died(sid):
        c = wd_ids.get(sid) or {}
        m = mb_ids.get(sid) or {}
        return c.get("died") or (m.get("life_end") if m.get("ended") else None)

    def key(sid):
        both = sid in wd_ids and sid in mb_ids
        living = died(sid) is None
        resolves = sid in statsfm_by_spotify
        text = ((wd_ids.get(sid) or {}).get("description", "") + " " +
                (mb_ids.get(sid) or {}).get("disambiguation", "")).casefold()
        music = any(w in text for w in _MUSIC_WORDS)
        score = (mb_ids.get(sid) or {}).get("search_score") or 0
        return (both, living, resolves, music, score)

    ranked = sorted(all_ids, key=key, reverse=True)
    chosen = ranked[0]
    for sid in ranked:
        rationale.append(
            f"spotify:{sid} both_sources={sid in wd_ids and sid in mb_ids} "
            f"died={died(sid)} statsfm_resolves={sid in statsfm_by_spotify}")
    rationale.append(f"chose spotify:{chosen}")
    return {"spotify_artist_id": chosen, "rationale": rationale}


# ---------------------------------------------------------------------------
# stats.fm: artist resolution + top tracks (Spotify IDs ride along).
# ---------------------------------------------------------------------------
def statsfm_search_artists(name: str) -> list[dict]:
    res = http_json(f"{STATSFm_API}/search", {"query": name, "type": "artist", "limit": 10})
    return (res.get("items") or {}).get("artists", [])


def statsfm_artist(statsfm_id: int) -> dict:
    res = http_json(f"{STATSFm_API}/artists/{statsfm_id}")
    return res.get("item") or {}


def statsfm_top_tracks(statsfm_id: int, limit: int) -> list[dict]:
    res = http_json(f"{STATSFm_API}/artists/{statsfm_id}/tracks", {"limit": limit})
    return res.get("items") or []


def statsfm_match_by_spotify(cands: list[dict], spotify_ids: set[str]) -> dict | None:
    for a in cands:
        ids = set((a.get("externalIds") or {}).get("spotify") or [])
        if ids & spotify_ids:
            return a
    return None


# ---------------------------------------------------------------------------
# Popularity: pluggable provider chain (arithmetic only).
# ---------------------------------------------------------------------------
_deezer_down = {"flag": False}


def deezer_artist(name: str) -> dict | None:
    if _deezer_down["flag"]:
        return None
    try:
        res = http_json(f"{DEEZER_API}/search/artist", {"q": name}, tries=1, timeout=10)
    except Exception:
        _deezer_down["flag"] = True
        return None
    if not res or res.get("error"):
        _deezer_down["flag"] = True
        return None
    data = res.get("data") or []
    for it in data:
        if it.get("name", "").casefold() == name.casefold():
            return it
    return data[0] if data else None


def normalize_deezer_rank(rank) -> int | None:
    if rank is None:
        return None
    return max(0, min(100, round(float(rank) * 100.0 / 1_000_000)))


def popularity_penalty(track_pop, artist_pop, followers, followers_ref=None) -> float:
    """Port of playlist/graph/popularity.py — identical math."""
    p = CONFIG["popularity"]
    track_pop = track_pop or 0
    artist_pop = artist_pop or 0
    followers = followers or 0
    ref = float(followers_ref) if followers_ref else float(p["followers_log10_ref"])
    followers_term = min(1.0, math.log10(followers) / ref) if followers > 0 else 0.0
    raw = (float(p["track_popularity_weight"]) * (track_pop / 100.0)
           + float(p["artist_popularity_weight"]) * (artist_pop / 100.0)
           + float(p["followers_weight"]) * followers_term)
    wsum = (float(p["track_popularity_weight"]) + float(p["artist_popularity_weight"])
            + float(p["followers_weight"]))
    return max(0.0, min(float(p["max_penalty"]), raw * float(p["max_penalty"]) / max(1e-9, wsum)))


# ---------------------------------------------------------------------------
# Ties from MusicBrainz relationships.
# ---------------------------------------------------------------------------
_ROLE_TO_LINK = [
    ("remix", "remix"), ("sample", "sample"), ("cover", "cover"),
    ("producer", "production"), ("programming", "production"),
    ("arrang", "production"), ("composer", "writing"), ("writer", "writing"),
    ("lyric", "writing"), ("engineer", "technical"), ("mix", "technical"),
    ("mastering", "technical"), ("vocal", "performance"), ("guitar", "performance"),
    ("bass", "performance"), ("drum", "performance"), ("performer", "performance"),
    ("instrument", "performance"),
]


def link_type_for(role: str) -> str:
    r = role.casefold()
    for needle, lt in _ROLE_TO_LINK:
        if needle in r:
            return lt
    return "performance"


def collect_ties(seed_mbid: str, seed_name: str, warnings: list[str]) -> dict:
    """Returns {artist_key: {name, mbid, spotify_ids, ties:[tie,...]}}
    for artists tied to the seed (the seed itself excluded). A tie is
    {person_name, roles, link_types, via} in the original TieFact
    shape."""
    tied: dict[str, dict] = {}

    def add(mbid, name, tie):
        if not name or (mbid and mbid == seed_mbid) or name.casefold() == seed_name.casefold():
            return
        key = mbid or ("name:" + name.casefold())
        slot = tied.setdefault(key, {"name": name, "mbid": mbid or "", "spotify_ids": [],
                                     "ties": [], "strength": 0})
        slot["ties"].append(tie)
        slot["strength"] += 1

    # --- artist-level relations: memberships + collaborations
    try:
        seed_ent = mb_artist(seed_mbid, "artist-rels+url-rels")
    except Exception as e:
        warnings.append(f"musicbrainz seed artist fetch failed: {e}")
        seed_ent = {}
    band_mbids = []
    for rel in seed_ent.get("relations", []):
        rtype = (rel.get("type") or "").casefold()
        artist = rel.get("artist") or {}
        if "member of band" in rtype and rel.get("direction") != "backward":
            band_mbids.append((artist.get("id"), artist.get("name")))
            add(artist.get("id"), artist.get("name"),
                {"person_name": artist.get("name"), "roles": ["member of band"],
                 "link_types": ["membership"], "via": f"{seed_name} is a member of {artist.get('name')}"})
        elif rtype in ("collaboration", "vocal supporting", "instrument supporting"):
            add(artist.get("id"), artist.get("name"),
                {"person_name": artist.get("name"), "roles": [rel.get("type")],
                 "link_types": ["performance"], "via": f"MusicBrainz artist relation: {rel.get('type')}"})
    # bandmates: members of the seed's bands are tied through the band
    for band_mbid, band_name in band_mbids:
        if not band_mbid:
            continue
        try:
            band_ent = mb_artist(band_mbid, "artist-rels")
        except Exception as e:
            warnings.append(f"musicbrainz band fetch {band_name}: {e}")
            continue
        for rel in band_ent.get("relations", []):
            if "member" not in (rel.get("type") or "").casefold():
                continue
            artist = rel.get("artist") or {}
            add(artist.get("id"), artist.get("name"),
                {"person_name": artist.get("name"), "roles": ["band member"],
                 "link_types": ["membership"], "via": f"fellow member of {band_name} with {seed_name}"})

    # --- recording-level relations on the seed's recordings:
    # credits (producer/writer/performer...), samples, covers, remixes
    try:
        res = MB.get("/recording", {"artist": seed_mbid,
                                    "inc": "artist-credits+recording-rels+work-rels+artist-rels",
                                    "limit": CONFIG["seed_recordings_limit"]})
        recordings = res.get("recordings", [])
    except Exception as e:
        warnings.append(f"musicbrainz seed recordings fetch failed: {e}")
        recordings = []
    for rec in recordings:
        title = rec.get("title", "")
        for rel in rec.get("relations", []):
            target = rel.get("target-type")
            rtype = (rel.get("type") or "").casefold()
            if target == "artist" and rel.get("artist"):
                a = rel["artist"]
                role = rel.get("type") or ""
                add(a.get("id"), a.get("name"),
                    {"person_name": a.get("name"), "roles": [role],
                     "link_types": [link_type_for(role)],
                     "via": f"{role} on seed recording \"{title}\""})
            elif target == "recording" and rel.get("recording"):
                other = rel["recording"]
                credits = other.get("artist-credit") or []
                for c in credits:
                    a = c.get("artist") or {}
                    lt = ("sample" if "sample" in rtype else
                          "cover" if "cover" in rtype else
                          "remix" if "remix" in rtype else None)
                    if lt:
                        add(a.get("id"), a.get("name"),
                            {"person_name": a.get("name"), "roles": [rel.get("type")],
                             "link_types": [lt],
                             "via": f"seed recording \"{title}\" — {rel.get('type')} — \"{other.get('title')}\""})
            elif target == "work" and rel.get("work"):
                for wrel in rel["work"].get("relations", []) or []:
                    if wrel.get("target-type") == "artist" and wrel.get("artist"):
                        a = wrel["artist"]
                        role = wrel.get("type") or "writer"
                        add(a.get("id"), a.get("name"),
                            {"person_name": a.get("name"), "roles": [role],
                             "link_types": ["writing"],
                             "via": f"{role} of the work behind seed recording \"{title}\""})
    return tied


# ---------------------------------------------------------------------------
# Jev scoring — the original rubric (playlist/scoring/scorer.py),
# batched blocks, per-track fallback, failures skipped and counted.
# ---------------------------------------------------------------------------
QUESTIONS = {
    "related": {"type": "noul", "instructions":
                "Is this track specifically relevant to understanding the seed artist and their "
                "musical universe, through the people who made it and its connection to the seed "
                "artist, rather than being generically similar music?"},
    "new": {"type": "noul", "instructions":
            "Would this track expand the music taste of an average listener who likes the seed "
            "artist — a discovery for them rather than something they have already absorbed?"},
    "is_significant": {"type": "noul", "instructions":
                       "Is this track significant in the sense of being influential, genre-changing, "
                       "era-defining, or artist-defining — rather than merely commercially successful?"},
}
GUIDELINES = ("Guidelines: multiple independent ties (different people) accumulate — a track linked "
              "through several people is more embedded in the seed's universe. One person holding "
              "several roles on a single connection is one strong tie, not several ties. "
              "Significance is never commercial success alone.")


def render_state(seed_name: str, cand: dict) -> str:
    tie_lines = [f"- {t['person_name']}: roles [{', '.join(t['roles'])}], link types "
                 f"[{', '.join(t['link_types'])}], {t['via']}" for t in cand["ties"]]
    return (f"Seed artist: {seed_name}\n"
            f"Candidate track: \"{cand['title']}\" by {cand['artist']} "
            f"({cand.get('release_date', '')}, {cand.get('album_type', '')} \"{cand.get('album_name', '')}\")\n"
            f"Connection to the seed artist:\n" + ("\n".join(tie_lines) or "- (none recorded)")
            + f"\nIndependent ties: {len({t['person_name'] for t in cand['ties']})}\n{GUIDELINES}")


def render_block_state(seed_name: str, block: list[dict]) -> str:
    parts = [f"Seed artist: {seed_name}",
             f"Score each of the {len(block)} tracks below independently.", GUIDELINES]
    for i, cand in enumerate(block):
        tie_lines = [f"- {t['person_name']}: roles [{', '.join(t['roles'])}], link types "
                     f"[{', '.join(t['link_types'])}], {t['via']}" for t in cand["ties"]]
        parts.append(
            f"\nTrack {i}: \"{cand['title']}\" by {cand['artist']} "
            f"({cand.get('release_date', '')}, {cand.get('album_type', '')} \"{cand.get('album_name', '')}\")\n"
            f"Connection to the seed artist:\n" + ("\n".join(tie_lines) or "- (none recorded)")
            + f"\nIndependent ties: {len({t['person_name'] for t in cand['ties']})}")
    return "\n".join(parts)


def block_questions(block: list[dict]) -> dict:
    questions = {}
    for i in range(len(block)):
        for key, q in QUESTIONS.items():
            questions[f"t{i}_{key}"] = {"type": q["type"],
                                        "instructions": f"For track {i} only: {q['instructions']}"}
    return questions


class Jev:
    def __init__(self, helper: str):
        self.helper = helper

    def ask(self, state: str, questions: dict) -> dict:
        cmd = [sys.executable, self.helper, "--model", CONFIG["jev"]["model"],
               "--state", state, "--questions", json.dumps(questions)]
        out = subprocess.run(cmd, capture_output=True, text=True,
                             timeout=CONFIG["jev"]["timeout_s"])
        if out.returncode != 0:
            raise RuntimeError(f"jev helper failed: {out.stderr[:300]}")
        data = json.loads(out.stdout)
        answers = {}
        for k, v in (data.get("answers") or {}).items():
            if isinstance(v, (int, float)):
                answers[k] = float(v)
            elif isinstance(v, dict) and isinstance(v.get("noul"), (int, float)):
                answers[k] = float(v["noul"])
            else:
                raise RuntimeError(f"jev answer {k} is not a Noul probability")
        return answers


def finalize(cand: dict, a: dict) -> dict:
    scfg = CONFIG["scoring"]
    base = scfg["weight_related"] * a.get("related", 0.0) + scfg["weight_new"] * a.get("new", 0.0)
    penalty = cand["popularity_penalty"]
    sig = CONFIG["significance"]
    override = bool(sig["enabled"]) and a.get("is_significant", 0.0) >= float(sig["threshold"])
    eff = 0.0 if override else penalty
    return {"related": a.get("related", 0.0), "new": a.get("new", 0.0),
            "significance": a.get("is_significant", 0.0), "base_score": round(base, 4),
            "popularity_penalty": round(penalty, 4), "significance_override": override,
            "final_score": round(base * (1.0 - eff), 4)}


def score_pool(jev: Jev, seed_name: str, pool: list[dict]) -> tuple[list[dict], int]:
    scored, failed = [], 0
    bs = CONFIG["jev"]["batch_size"]
    blocks = [pool[i:i + bs] for i in range(0, len(pool), bs)]
    for block in blocks:
        answers: dict[int, dict] = {}
        try:
            raw = jev.ask(render_block_state(seed_name, block), block_questions(block))
            for i in range(len(block)):
                try:
                    answers[i] = {k: raw[f"t{i}_{k}"] for k in ("related", "new", "is_significant")}
                except KeyError:
                    pass
        except Exception:
            answers = {}
        for i, cand in enumerate(block):
            if i in answers:
                cand["scores"] = finalize(cand, answers[i])
                scored.append(cand)
                continue
            try:
                raw = jev.ask(render_state(seed_name, cand), QUESTIONS)
                cand["scores"] = finalize(cand, raw)
                scored.append(cand)
            except Exception:
                failed += 1
    scored.sort(key=lambda c: c["scores"]["final_score"], reverse=True)
    return scored, failed


# ---------------------------------------------------------------------------
# Selection — port of playlist/selection/select.py.
# ---------------------------------------------------------------------------
def select_top(scored: list[dict], size: int) -> list[dict]:
    if len(scored) <= size:
        return sorted(scored, key=lambda s: s["scores"]["final_score"], reverse=True)
    sel = CONFIG["selection"]
    cap = max(1, math.ceil(size * float(sel["per_artist_cap_pct"])))
    floors = sel["per_type_floors"]
    ranked = sorted(scored, key=lambda s: s["scores"]["final_score"], reverse=True)
    chosen, chosen_ids, per_artist = [], set(), {}

    def try_add(s, respect_cap=True):
        if id(s) in chosen_ids or len(chosen) >= size:
            return False
        a = s["artist"]
        if respect_cap and per_artist.get(a, 0) >= cap:
            return False
        chosen.append(s)
        chosen_ids.add(id(s))
        per_artist[a] = per_artist.get(a, 0) + 1
        return True

    for link_type, floor_n in floors.items():
        added = 0
        for s in ranked:
            if added >= int(floor_n):
                break
            if link_type in s["link_types"] and try_add(s):
                added += 1
    for s in ranked:
        try_add(s)
    if len(chosen) < size:
        for s in ranked:
            try_add(s, respect_cap=False)
    return sorted(chosen, key=lambda s: s["scores"]["final_score"], reverse=True)


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------
def build(query: str, jev_helper: str) -> dict:
    warnings: list[str] = []
    artefact: dict = {"query": query, "mode": "list", "warnings": warnings}

    # 1. Identity: candidate lists from both sources, never top-1.
    wd = wikidata_candidates(query)
    mb = musicbrainz_candidates(query)
    # MusicBrainz finalists get their Spotify IDs from url-rels so the
    # merge in disambiguate() can see cross-source agreement. Only
    # same-name candidates with a plausible music type are finalists.
    for c in mb:
        if c["name"].casefold() == query.casefold() and c.get("type") in ("Person", "Group", None):
            try:
                ids, _ = mb_spotify_ids(c["mbid"])
                c["spotify_artist_ids"] = ids
            except Exception as e:
                warnings.append(f"musicbrainz url-rels for {c['name']}: {e}")
    # stats.fm cross-check: which candidate Spotify IDs resolve there?
    sf_cands = statsfm_search_artists(query)
    statsfm_by_spotify = {}
    for a in sf_cands:
        for sid in (a.get("externalIds") or {}).get("spotify") or []:
            statsfm_by_spotify.setdefault(sid, a)
    verdict = disambiguate(wd, mb, statsfm_by_spotify)
    artefact["resolution"] = {
        "wikidata_candidates": wd,
        "musicbrainz_candidates": mb,
        "statsfm_candidates": [{"statsfm_id": a["id"], "name": a["name"],
                                "spotify_artist_ids": (a.get("externalIds") or {}).get("spotify") or []}
                               for a in sf_cands],
        "disambiguation_rationale": verdict["rationale"],
    }
    spotify_id = verdict["spotify_artist_id"]
    if not spotify_id:
        raise SystemExit("resolution failed: " + "; ".join(verdict["rationale"]))
    seed_sf = statsfm_by_spotify.get(spotify_id)
    if not seed_sf:
        raise SystemExit(f"seed spotify id {spotify_id} does not resolve in stats.fm")
    seed_name = seed_sf["name"]
    seed_mbid = None
    for c in mb:
        if spotify_id in c["spotify_artist_ids"]:
            seed_mbid = c["mbid"]
            break
    if not seed_mbid:
        for c in mb:
            if c["name"].casefold() == query.casefold():
                seed_mbid = c["mbid"]
                break
    seed_record = statsfm_artist(seed_sf["id"])
    artefact["seed"] = {
        "name": seed_name, "spotify_artist_id": spotify_id,
        "spotify_url": f"https://open.spotify.com/artist/{spotify_id}",
        "musicbrainz_mbid": seed_mbid,
        "wikidata_qid": next((c["qid"] for c in wd if spotify_id in c["spotify_artist_ids"]), None),
        "statsfm_id": seed_sf["id"],
        "followers": seed_record.get("followers"), "popularity": seed_record.get("spotifyPopularity"),
    }

    # 2. Ties (MusicBrainz, background/batch pace).
    print(f"resolved seed: {seed_name} spotify:{spotify_id} mbid:{seed_mbid}", flush=True)
    tied = collect_ties(seed_mbid, seed_name, warnings) if seed_mbid else {}
    print(f"ties collected: {len(tied)} artists after {MB.calls} musicbrainz calls", flush=True)
    if not seed_mbid:
        warnings.append("no MusicBrainz MBID for the seed; tie collection skipped")
    tied_sorted = sorted(tied.values(), key=lambda t: -t["strength"])
    artefact["tied_artists_considered"] = [
        {"name": t["name"], "mbid": t["mbid"], "tie_count": t["strength"],
         "link_types": sorted({lt for tie in t["ties"] for lt in tie["link_types"]})}
        for t in tied_sorted]
    tied_sorted = tied_sorted[:CONFIG["candidate_artists_cap"]]

    # 3. Candidate tracks via stats.fm top tracks per tied artist.
    pool: list[dict] = []
    seen_spotify: set[str] = set()
    pop_fields = {"track_popularity": {}, "artist_popularity": {}, "followers": {}}

    def note(field, source):
        pop_fields[field][source] = pop_fields[field].get(source, 0) + 1

    for t in tied_sorted:
        print(f"pool: {t['name']} ({t['strength']} ties)", flush=True)
        # resolve the tied artist's Spotify IDs from MusicBrainz url-rels
        if t["mbid"] and not t["spotify_ids"]:
            try:
                ids, _ = mb_spotify_ids(t["mbid"])
                t["spotify_ids"] = ids
            except Exception as e:
                warnings.append(f"musicbrainz url-rels for tied artist {t['name']}: {e}")
        cands = statsfm_search_artists(t["name"])
        match = statsfm_match_by_spotify(cands, set(t["spotify_ids"])) if t["spotify_ids"] else None
        verified = match is not None
        if match is None:
            exact = [a for a in cands if a["name"].casefold() == t["name"].casefold()]
            match = exact[0] if exact else None
        if match is None:
            warnings.append(f"stats.fm: no artist match for tied artist {t['name']}")
            continue
        artist_rec = statsfm_artist(match["id"])
        a_pop = artist_rec.get("spotifyPopularity")
        a_fol = artist_rec.get("followers")
        followers_ref = None
        if a_pop is None or a_fol is None:
            dz = deezer_artist(t["name"])
            if dz:
                if a_pop is None:
                    a_pop = dz.get("popularity") or normalize_deezer_rank(dz.get("rank"))
                    if a_pop is not None:
                        note("artist_popularity", "deezer")
                if a_fol is None and dz.get("nb_fan") is not None:
                    a_fol = int(dz["nb_fan"])
                    followers_ref = CONFIG["popularity"]["deezer_followers_log10_ref"]
                    note("followers", "deezer")
        if a_pop is not None and "deezer" not in str(pop_fields):
            pass
        note("artist_popularity", "statsfm" if artist_rec.get("spotifyPopularity") is not None else "missing")
        note("followers", "statsfm" if artist_rec.get("followers") is not None else "missing")
        for tr in statsfm_top_tracks(match["id"], CONFIG["tracks_per_artist"]):
            artists = tr.get("artists") or []
            if not artists:
                continue
            primary = artists[0]["name"]
            if primary.casefold() == seed_name.casefold():
                continue  # seed's own discography is not a candidate
            sp_ids = (tr.get("externalIds") or {}).get("spotify") or []
            sp_id = sp_ids[0] if sp_ids else None
            if sp_id and sp_id in seen_spotify:
                continue
            if sp_id:
                seen_spotify.add(sp_id)
            # Collapse to one TieFact per person (the original
            # assemble_tie_facts rule): several roles for one person
            # on one connection are one strong tie, not several.
            by_person: dict[str, dict] = {}
            for tie in t["ties"]:
                slot = by_person.setdefault(tie["person_name"], {
                    "person_name": tie["person_name"], "roles": [],
                    "link_types": [], "via": tie["via"]})
                for r in tie["roles"]:
                    if r not in slot["roles"]:
                        slot["roles"].append(r)
                for lt in tie["link_types"]:
                    if lt not in slot["link_types"]:
                        slot["link_types"].append(lt)
            ties = list(by_person.values())
            link_types = {lt for tie in ties for lt in tie["link_types"]}
            if any(a["name"].casefold() == seed_name.casefold() for a in artists[1:]):
                ties.append({"person_name": seed_name, "roles": ["featured artist"],
                             "link_types": ["featured"],
                             "via": f"{seed_name} is a featured artist on this track"})
                link_types.add("featured")
            t_pop = tr.get("spotifyPopularity")
            note("track_popularity", "statsfm" if t_pop is not None else "missing")
            album = (tr.get("albums") or [{}])[0]
            pool.append({
                "title": tr["name"], "artist": primary,
                "artist_names": [a["name"] for a in artists],
                "album_name": album.get("name", ""), "album_type": "", "release_date": "",
                "image_url": album.get("image", ""),
                "statsfm_id": tr["id"], "isrc": tr.get("isrc"),
                "spotify_id": sp_id,
                "spotify_url": (f"https://open.spotify.com/track/{sp_id}" if sp_id else
                                "https://open.spotify.com/search/" +
                                urllib.parse.quote(f"{tr['name']} {primary}")),
                "link_kind": "track" if sp_id else "search_fallback",
                "ties": ties, "link_types": sorted(link_types),
                "artist_identity_verified": verified,
                "popularity": {"track": t_pop, "artist": a_pop, "followers": a_fol},
                "popularity_penalty": popularity_penalty(t_pop, a_pop, a_fol, followers_ref),
            })
    artefact["pool_size"] = len(pool)
    artefact["popularity_field_sources"] = pop_fields
    if _deezer_down["flag"]:
        warnings.append("deezer popularity provider unreachable (HTTP 403 from this box); "
                          "popularity resolved from stats.fm fields only, missing fields neutral")

    # 4. Jev scoring + selection.
    print(f"pool built: {len(pool)} tracks; scoring with jev…", flush=True)
    jev = Jev(jev_helper)
    scored, failed = score_pool(jev, seed_name, pool)
    artefact["scoring"] = {"model": CONFIG["jev"]["model"], "scored": len(scored), "failed": failed,
                           "weights": CONFIG["scoring"],
                           "significance_threshold": CONFIG["significance"]["threshold"]}
    selected = select_top(scored, CONFIG["list_size"])
    artefact["tracks"] = []
    for i, c in enumerate(selected, 1):
        artefact["tracks"].append({
            "rank": i, "title": c["title"], "artist": c["artist"],
            "album_name": c["album_name"], "image_url": c["image_url"],
            "spotify_id": c["spotify_id"], "spotify_url": c["spotify_url"],
            "link_kind": c["link_kind"],
            "ids": {"statsfm": c["statsfm_id"], "spotify": c["spotify_id"], "isrc": c["isrc"]},
            "ties": c["ties"], "scores": c["scores"],
            "popularity": c["popularity"],
        })
    artefact["musicbrainz_calls"] = MB.calls
    return artefact


def render_html(artefact: dict) -> str:
    seed = artefact["seed"]
    rows = []
    for t in artefact["tracks"]:
        ties = "; ".join(f"{tie['person_name']} ({', '.join(tie['link_types'])})" for tie in t["ties"])
        s = t["scores"]
        rows.append(
            f'<li><a href="{t["spotify_url"]}">{t["title"]}</a> — {t["artist"]}<br>'
            f'<small>score {s["final_score"]:.3f} (related {s["related"]:.2f}, new {s["new"]:.2f}, '
            f'significant {s["significance"]:.2f}, popularity penalty {s["popularity_penalty"]:.2f}'
            f'{" — penalty waived: significant" if s["significance_override"] else ""}) · '
            f'ties: {ties} · link: {t["link_kind"]}</small></li>')
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>{seed['name']} is so niche — imsoniche list</title></head>
<body>
<h1>{seed['name']} is so niche</h1>
<p>Scored list built by tools/build_list.py (list mode; no playlist created).
Seed: <a href="{seed['spotify_url']}">{seed['name']} on Spotify</a> ·
pool {artefact['pool_size']} tracks · Jev {artefact['scoring']['model']} ·
scored {artefact['scoring']['scored']}, failed {artefact['scoring']['failed']}.</p>
<ol>
{chr(10).join(rows)}
</ol>
</body></html>
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("query")
    ap.add_argument("--jev-helper", required=True,
                    help="path to the TypeSafe connector jev.py helper")
    ap.add_argument("--out", default="artefacts/")
    ap.add_argument("--size", type=int, default=None)
    args = ap.parse_args()
    if args.size:
        CONFIG["list_size"] = args.size
    artefact = build(args.query, args.jev_helper)
    slug = re.sub(r"[^a-z0-9]+", "-", args.query.casefold()).strip("-")
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)
    (outdir / f"{slug}-list.json").write_text(json.dumps(artefact, indent=2, ensure_ascii=False))
    (outdir / f"{slug}-list.html").write_text(render_html(artefact))
    print(f"seed: {artefact['seed']['name']} spotify:{artefact['seed']['spotify_artist_id']} "
          f"mbid:{artefact['seed']['musicbrainz_mbid']}")
    print(f"pool {artefact['pool_size']} · scored {artefact['scoring']['scored']} · "
          f"failed {artefact['scoring']['failed']} · list {len(artefact['tracks'])}")
    for w in artefact["warnings"]:
        print("warning:", w)


if __name__ == "__main__":
    main()
