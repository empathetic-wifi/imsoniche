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
// against the same data prod serves. Each track's image_url is its
// real album artwork (640px, i.scdn.co), sourced per track from the
// track's public Spotify embed page — the connector's playlist
// payload carries no artwork, so it couldn't come from there. One
// field the earlier fixture shape carried is NOT real here:
// album_url is omitted rather than invented, because the connector
// payload includes no album fields. (The three Olivia picker
// artists likewise carry their real Spotify artist IDs and images,
// sourced per artist from the artist's public embed page. The two
// Dean picker artists keep generated data throughout — their
// fixture artist IDs are not real Spotify IDs, so no real artist
// image exists to source for them.)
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
      id: "1McMsnEElThX1knmY4oliG",
      name: "Olivia Rodrigo",
      image_url: "https://i.scdn.co/image/ab6761610000e5ebb14eb4dcfd2f3858bed06e44",
      followers: 41220877,
      popularity: 91,
      genres: ["pop", "alt pop"]
    },
    {
      id: "4BoRxUdrcgbbq1rxJvvhg9",
      name: "Olivia Newton-John",
      image_url: "https://i.scdn.co/image/1d79d76e9f3d51972ea43e8b4542dcee7f76a8b2",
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
  // order — ranks 1-20. Titles, artist credits, durations, track
  // IDs and album artwork are all the playlist's own (see header
  // note).
  var TRACK_DEFS = [
    // [rank, id, title, artist, duration_ms, image_url]
    [1, "7MZHqgTVTnN6xZGYAcEEAf", "Rein Me In (with Olivia Dean)", "Sam Fender, Olivia Dean", 339410, "https://i.scdn.co/image/ab67616d0000b273ae318205b51b71541a2df121"],
    [2, "2l7UudWZ44l1WbHx6ANod9", "Homesick (with Sam Fender)", "Noah Kahan, Sam Fender", 194416, "https://i.scdn.co/image/ab67616d0000b273a563e20c321b2a23dd4e8a75"],
    [3, "2A6953PS94eO0meHdn3GvO", "Home (feat. Sinéad Harnett)", "Rudimental, Sinéad Harnett", 232440, "https://i.scdn.co/image/ab67616d0000b2738d879f108f3ef1b2086c67e8"],
    [4, "5Jpz4nv8nA6FIYO5gEyQa2", "Alibi (feat. Rudimental)", "Ella Henderson, Rudimental", 184852, "https://i.scdn.co/image/ab67616d0000b27331ed6460c3b1b81e0df5b293"],
    [5, "1gOUAjr6zodAKzK8MKcyEl", "Gone For The Night (feat. Liam Bailey, BackRoad Gee, Scrufizzer & Shakes)", "Disrupta, Rudimental, Liam Bailey, BackRoad Gee, Scrufizzer, Shakes", 138191, "https://i.scdn.co/image/ab67616d0000b273e4d1ab6620c7e2275990d040"],
    [6, "1i4AhNGD2x7pMRm0GPpYxg", "Bloodstream", "Ed Sheeran, Rudimental", 308876, "https://i.scdn.co/image/ab67616d0000b2733dc1ad51381cfbb9800bced8"],
    [7, "3y2n5NK00MY4S67NxAJjsV", "Be Somebody", "James Vincent McMorrow, Rudimental", 224826, "https://i.scdn.co/image/ab67616d0000b273e46e5480c768532f18fc8163"],
    [8, "24Hzd4FPhz0HPx9jhM9cap", "Something About You (with Rudimental)", "Elderbrook, Rudimental", 203200, "https://i.scdn.co/image/ab67616d0000b2738fc22e97e0d1f3edcbe5b8d1"],
    [9, "10HXM2zzCeHj9KSQcbNA19", "Part 1", "Ezra Collective", 44666, "https://i.scdn.co/image/ab67616d0000b2736d02e8be17bfe4eb4afb2141"],
    [10, "39QDO1CMwXHDPdw8cjJpTi", "Beto’s Horns - Ezra Collective remix", "Fred again.., CA7RIEL & Paco Amoroso, Ezra Collective", 289927, "https://i.scdn.co/image/ab67616d0000b273c973bb322768e709517dcc63"],
    [11, "4mkIH8ixbQ7cpOvhzEL7jc", "Dear Jean", "Loyle Carner", 103340, "https://i.scdn.co/image/ab67616d0000b273b8fc4ee31953f1133106d64a"],
    [12, "2Yk44lQXJDw9jySBTOB0Ag", "Take It Slow (feat. Loyle Carner)", "ENNY, Loyle Carner", 221250, "https://i.scdn.co/image/ab67616d0000b273902d60d5abea1937e2a5ee2a"],
    [13, "5Jwh9paNfKbgeVxVv5cCQp", "I Wonder Why", "Joesef, Loyle Carner", 228347, "https://i.scdn.co/image/ab67616d0000b273db6f7c20d3a52b0d21eb74df"],
    [14, "7c9T1m1RrtAWopKQVvFC3D", "Let It Go", "Erick the Architect, Loyle Carner, FARR", 223641, "https://i.scdn.co/image/ab67616d0000b273f04680d7119c4fea3e23cc95"],
    [15, "5KmNFz2Ve8ITrTMvAcJOsw", "When a Man Cries", "Leon Bridges", 231960, "https://i.scdn.co/image/ab67616d0000b273f48c6b7df709454b5785253e"],
    [16, "01psXbOBykOM12RHATPCjr", "Doris", "Khruangbin, Leon Bridges", 230137, "https://i.scdn.co/image/ab67616d0000b27328e12bc569f20d9f8ebff84c"],
    [17, "3V0nnQhqvbE3JmiDdnzQFQ", "July (feat. Leon Bridges)", "Noah Cyrus, Leon Bridges", 152280, "https://i.scdn.co/image/ab67616d0000b273acebb58ea70a6e5ff1c4d261"],
    [18, "4CXYAsd8WrVbxvbJ4k22gy", "Strange & Beautiful (I'll Put a Spell On You) - From KCRW.Presents", "Aqualung", 231880, "https://i.scdn.co/image/ab67616d0000b273ad68577970b2ceaaad7001c7"],
    [19, "5qJ21fDnM8aChMsKPa2Ug3", "Drumline", "El Michels Affair", 99694, "https://i.scdn.co/image/ab67616d0000b273254dcee8f3101eb71c2b6264"],
    [20, "4uEj2xWQGQtaHJCCLIVu8e", "Intro", "El Michels Affair meets Liam Bailey, El Michels Affair, Liam Bailey", 21842, "https://i.scdn.co/image/ab67616d0000b273b75a3d1dd00a9e96b9ae3a28"]
  ];

  var TRACKS = TRACK_DEFS.map(function (d) {
    return {
      rank: d[0],
      id: d[1],
      title: d[2],
      artist: d[3],
      duration_ms: d[4],
      image_url: d[5],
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
