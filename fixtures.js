// imsoniche — mock data for mock_mode (see config.js).
//
// Shapes match the backend contracts in README.md exactly:
//   search -> { artists: [{ id, name, image_url, spotify_url,
//                           followers, popularity, genres }] }
//   build  -> { playlist_id, playlist_url, track_count, added_count,
//               tracks: [{ rank, id, title, artist, duration_ms,
//                           image_url, spotify_url }] }
//
// The build result below is a REAL playlist from Sam's own Spotify
// account — the 20-track "olivia dean is so niche" — with all 20 of
// its tracks verbatim: real titles, artist credits, durations and
// track IDs, pulled from the playlist itself, so mock mode demos
// against the same data prod serves. Two fields the earlier fixture
// shape carried are NOT real here: the Spotify connector's playlist
// payload includes no album artwork or album fields, so image_url
// falls back to generated cover art (data URIs, as the other fixture
// data uses) and album_url is omitted rather than invented. (The
// other picker artists keep generated data throughout.)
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

  // The fixture build's track units: all 20 tracks of the real
  // "olivia dean is so niche" playlist, verbatim and in playlist
  // order — ranks 1-20. Titles, artist credits, durations and
  // track IDs are the playlist's own; only the cover art is
  // generated (see header note).
  var TRACK_DEFS = [
    // [rank, id, title, artist, duration_ms, colourA, colourB, initials]
    [1, "7MZHqgTVTnN6xZGYAcEEAf", "Rein Me In (with Olivia Dean)", "Sam Fender, Olivia Dean", 339410, "#1379F9", "#0a4d9e", "RM"],
    [2, "2l7UudWZ44l1WbHx6ANod9", "Homesick (with Sam Fender)", "Noah Kahan, Sam Fender", 194416, "#EB5297", "#a12c5e", "HW"],
    [3, "2A6953PS94eO0meHdn3GvO", "Home (feat. Sinéad Harnett)", "Rudimental, Sinéad Harnett", 232440, "#F59110", "#9c5c07", "HF"],
    [4, "5Jpz4nv8nA6FIYO5gEyQa2", "Alibi (feat. Rudimental)", "Ella Henderson, Rudimental", 184852, "#9FCC39", "#5d8a1d", "AF"],
    [5, "1gOUAjr6zodAKzK8MKcyEl", "Gone For The Night (feat. Liam Bailey, BackRoad Gee, Scrufizzer & Shakes)", "Disrupta, Rudimental, Liam Bailey, BackRoad Gee, Scrufizzer, Shakes", 138191, "#9369BF", "#5b3a80", "GF"],
    [6, "1i4AhNGD2x7pMRm0GPpYxg", "Bloodstream", "Ed Sheeran, Rudimental", 308876, "#3b3b98", "#1d1d52", "B"],
    [7, "3y2n5NK00MY4S67NxAJjsV", "Be Somebody", "James Vincent McMorrow, Rudimental", 224826, "#1379F9", "#0a4d9e", "BS"],
    [8, "24Hzd4FPhz0HPx9jhM9cap", "Something About You (with Rudimental)", "Elderbrook, Rudimental", 203200, "#EB5297", "#a12c5e", "SA"],
    [9, "10HXM2zzCeHj9KSQcbNA19", "Part 1", "Ezra Collective", 44666, "#F59110", "#9c5c07", "P"],
    [10, "39QDO1CMwXHDPdw8cjJpTi", "Beto’s Horns - Ezra Collective remix", "Fred again.., CA7RIEL & Paco Amoroso, Ezra Collective", 289927, "#9FCC39", "#5d8a1d", "BS"],
    [11, "4mkIH8ixbQ7cpOvhzEL7jc", "Dear Jean", "Loyle Carner", 103340, "#9369BF", "#5b3a80", "DJ"],
    [12, "2Yk44lQXJDw9jySBTOB0Ag", "Take It Slow (feat. Loyle Carner)", "ENNY, Loyle Carner", 221250, "#3b3b98", "#1d1d52", "TI"],
    [13, "5Jwh9paNfKbgeVxVv5cCQp", "I Wonder Why", "Joesef, Loyle Carner", 228347, "#1379F9", "#0a4d9e", "IW"],
    [14, "7c9T1m1RrtAWopKQVvFC3D", "Let It Go", "Erick the Architect, Loyle Carner, FARR", 223641, "#EB5297", "#a12c5e", "LI"],
    [15, "5KmNFz2Ve8ITrTMvAcJOsw", "When a Man Cries", "Leon Bridges", 231960, "#F59110", "#9c5c07", "WA"],
    [16, "01psXbOBykOM12RHATPCjr", "Doris", "Khruangbin, Leon Bridges", 230137, "#9FCC39", "#5d8a1d", "D"],
    [17, "3V0nnQhqvbE3JmiDdnzQFQ", "July (feat. Leon Bridges)", "Noah Cyrus, Leon Bridges", 152280, "#9369BF", "#5b3a80", "JF"],
    [18, "4CXYAsd8WrVbxvbJ4k22gy", "Strange & Beautiful (I'll Put a Spell On You) - From KCRW.Presents", "Aqualung", 231880, "#3b3b98", "#1d1d52", "SB"],
    [19, "5qJ21fDnM8aChMsKPa2Ug3", "Drumline", "El Michels Affair", 99694, "#1379F9", "#0a4d9e", "D"],
    [20, "4uEj2xWQGQtaHJCCLIVu8e", "Intro", "El Michels Affair meets Liam Bailey, El Michels Affair, Liam Bailey", 21842, "#EB5297", "#a12c5e", "I"]
  ];

  var TRACKS = TRACK_DEFS.map(function (d) {
    return {
      rank: d[0],
      id: d[1],
      title: d[2],
      artist: d[3],
      duration_ms: d[4],
      image_url: artURI(d[5], d[6], d[7]),
      spotify_url: "https://open.spotify.com/track/" + d[1]
    };
  });

  var BUILD_RESULT = {
    playlist_id: "0J65xzhqanipMJoSMGl0V1",
    playlist_url: "https://open.spotify.com/playlist/0J65xzhqanipMJoSMGl0V1",
    track_count: 20,
    added_count: 20,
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
