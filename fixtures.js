// imsoniche — mock data for mock_mode (see config.js).
//
// Shapes match the backend contracts in README.md exactly:
//   search -> { artists: [{ id, name, image_url, spotify_url,
//                           followers, popularity, genres }] }
//   build  -> { playlist_id, playlist_url, track_count, added_count,
//               tracks: [{ rank, id, title, artist, image_url,
//                           spotify_url, album_url }] }
//
// The build result below is a REAL playlist from Sam's own Spotify
// account — "olivia dean is so niche" — with its real first tracks,
// so mock mode demos against the same data prod serves. (The other
// picker artists keep generated cover art: data URIs, no external
// images. Track art is the tracks' real album artwork.)
(function () {
  function artURI(c1, c2, label) {
    var svg =
      "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'>" +
      "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>" +
      "<stop offset='0' stop-color='" + c1 + "'/>" +
      "<stop offset='1' stop-color='" + c2 + "'/></linearGradient></defs>" +
      "<rect width='300' height='300' fill='url(#g)'/>" +
      "<circle cx='215' cy='85' r='52' fill='rgba(255,255,255,0.35)'/>" +
      "<circle cx='80' cy='225' r='34' fill='rgba(0,0,0,0.18)'/>" +
      "<text x='150' y='168' font-family='Helvetica,Arial,sans-serif' " +
      "font-size='44' font-weight='bold' fill='rgba(255,255,255,0.92)' " +
      "text-anchor='middle'>" + label + "</text></svg>";
    return "data:image/svg+xml," + encodeURIComponent(svg);
  }

  var ARTISTS = [
    {
      // The seed artist of the fixture build below — her real
      // Spotify artist ID and image.
      id: "00x1fYSGhdqScXBRpSj3DW",
      name: "Olivia Dean",
      image_url: "https://image-cdn-ak.spotifycdn.com/image/ab6761610000e5eb5c7577ad44daeb7ce4b941a1",
      followers: 2841130,
      popularity: 84,
      genres: ["uk soul", "neo soul", "alt pop"]
    },
    {
      id: "00xJc2kYpzQlVnHfEaRtS2",
      name: "Olivia Rodrigo",
      image_url: artURI("#9369BF", "#5b3a80", "OR"),
      followers: 41220877,
      popularity: 91,
      genres: ["pop", "alt pop"]
    },
    {
      id: "00xJc2kYpzQlVnHfEaRtS3",
      name: "Olivia Newton-John",
      image_url: artURI("#EB5297", "#a12c5e", "ON"),
      followers: 1983402,
      popularity: 68,
      genres: ["soft rock", "adult contemporary"]
    },
    {
      id: "00xJc2kYpzQlVnHfEaRtS4",
      name: "Dean Blunt",
      image_url: artURI("#1379F9", "#0a4d9e", "DB"),
      followers: 212540,
      popularity: 52,
      genres: ["experimental", "hypnagogic pop"]
    },
    {
      id: "00xJc2kYpzQlVnHfEaRtS5",
      name: "Dean Lewis",
      image_url: artURI("#F59110", "#9c5c07", "DL"),
      followers: 6104255,
      popularity: 76,
      genres: ["pop", "singer-songwriter"]
    }
  ];

  ARTISTS.forEach(function (a) {
    a.spotify_url = "https://open.spotify.com/artist/" + a.id;
  });

  // The fixture build's track units: the first 8 tracks of the real
  // "olivia dean is so niche" playlist, verbatim — real titles,
  // artists, album artwork and Spotify URLs. All 8 are from the
  // album "The Art of Loving" (hence one artwork URL and one
  // album_url). Ranks are the mosaic's sampled log ranks
  // (1, 5, 10, 20, 40, 60, 80, 100) so all 8 units render.
  var ALBUM_URL = "https://open.spotify.com/album/0l8zYqoUeBYg47Gmevq9HZ";
  var ALBUM_ART = "https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e029a336bfb6d40bbd90a507417";

  var TRACK_DEFS = [
    // [rank, id, title, artist]
    [1, "1TZgdopOZCUxpS5bp1i0Zz", "The Art of Loving (Intro)", "Olivia Dean"],
    [5, "7qEiBWlztvDFrILdizFULx", "Nice To Each Other", "Olivia Dean"],
    [10, "2dmBAIjIfisvCG7G9YEh0g", "Lady Lady", "Olivia Dean"],
    [20, "15yaPgTazHHemSnHYYl8HO", "Close Up", "Olivia Dean"],
    [40, "6sGIMrtIzQjdzNndVxe397", "So Easy (To Fall In Love)", "Olivia Dean"],
    [60, "3Vd4fHzwS6pBS3muymjiDi", "Let Alone The One You Love", "Olivia Dean"],
    [80, "0mYXRQpTGjaLJt1l9MY4ps", "Man I Need", "Olivia Dean"],
    [100, "28HadeGsalBfbVfMEkCcF7", "Something Inbetween", "Olivia Dean"]
  ];

  var TRACKS = TRACK_DEFS.map(function (d) {
    return {
      rank: d[0],
      id: d[1],
      title: d[2],
      artist: d[3],
      image_url: ALBUM_ART,
      spotify_url: "https://open.spotify.com/track/" + d[1],
      album_url: ALBUM_URL
    };
  });

  var BUILD_RESULT = {
    playlist_id: "1ENaxMZvNmHgGxqb2OkrUg",
    playlist_url: "https://open.spotify.com/playlist/1ENaxMZvNmHgGxqb2OkrUg",
    track_count: 841,
    added_count: 100,
    pool_size: 8412,
    tracks: TRACKS
  };

  window.IMSONICHE_FIXTURES = {
    artists: ARTISTS,
    build_result: BUILD_RESULT,

    search: function (query) {
      var q = (query || "").trim().toLowerCase();
      if (!q) return { artists: [] };
      return {
        artists: ARTISTS.filter(function (a) {
          return a.name.toLowerCase().indexOf(q) !== -1;
        })
      };
    }
  };
})();
