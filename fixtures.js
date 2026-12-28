// imsoniche — mock data for mock_mode (see config.js).
//
// Shapes match the backend contracts in README.md exactly:
//   search -> { artists: [{ id, name, image_url, spotify_url,
//                           followers, popularity, genres }] }
//   build  -> { playlist_id, playlist_url, track_count, added_count,
//               tracks: [{ rank, id, title, artist, image_url, spotify_url }] }
//
// Cover art is generated inline SVG (data URIs) — no external images.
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
      id: "00xJc2kYpzQlVnHfEaRtS1",
      name: "Olivia Dean",
      image_url: artURI("#9FCC39", "#5d8a1d", "OD"),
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

  // Ranked universe for the Olivia Dean fixture build: her own songs
  // plus the credits graph around her (producers, collaborators,
  // sample sources, adjacent voices). 24 tracks, ranks sparse past
  // 20 (see RANKS below) so all 8 sampled log ranks exist.
  var TRACK_DEFS = [
    // [title, artist, colourA, colourB, initials]
    ["Dive", "Olivia Dean", "#1379F9", "#0a4d9e", "Di"],
    ["The Hardest Part", "Olivia Dean", "#EB5297", "#a12c5e", "HP"],
    ["River", "Leon Bridges", "#F59110", "#9c5c07", "Rv"],
    ["Ok Love You Bye", "Olivia Dean", "#9FCC39", "#5d8a1d", "Ok"],
    ["No Confusion", "Ezra Collective ft. Kojey Radical", "#9369BF", "#5b3a80", "NC"],
    ["Be My Own Boyfriend", "Olivia Dean", "#EB5297", "#6e1f45", "BM"],
    ["What Am I Gonna Do On Sundays?", "Olivia Dean", "#1379F9", "#083a75", "Su"],
    ["Process", "Sampha", "#3b3b98", "#1d1d52", "Pr"],
    ["Touching Toes", "Olivia Dean", "#F59110", "#7a4705", "TT"],
    ["UFO", "Olivia Dean", "#9369BF", "#41255e", "UFO"],
    ["Angel", "SAULT", "#22223b", "#4a4e69", "An"],
    ["Time", "Olivia Dean", "#9FCC39", "#46650f", "Ti"],
    ["Free Mind", "Tems", "#c9184a", "#590d22", "FM"],
    ["Echo", "Olivia Dean", "#1379F9", "#065a60", "Ec"],
    ["Wildfires", "SAULT", "#bc4749", "#5f2122", "Wf"],
    ["Ladies Room", "Olivia Dean", "#EB5297", "#7d244c", "LR"],
    ["Plastic 100°C", "Sampha", "#457b9d", "#1d3557", "P1"],
    ["Carmen", "Olivia Dean", "#F59110", "#8a520a", "Ca"],
    ["Getting Older", "Jordan Rakei", "#2a9d8f", "#14524b", "GO"],
    ["Messy", "Olivia Dean", "#9369BF", "#4c2a6e", "Me"],
    ["Borderline", "Cleo Sol", "#e9c46a", "#9c7a1e", "Bo"],
    ["Danger", "Olivia Dean", "#d90429", "#6e0315", "Da"],
    ["Sunflower", "Tom Misch ft. John Mayer", "#f4a261", "#a35c1d", "Sf"],
    ["Slowly", "Olivia Dean", "#5e60ce", "#2b2d6e", "Sl"]
  ];

  // Ranks are sparse past 20 so every log rank the mosaic samples
  // (1, 5, 10, 20, 40, 60, 80, 100) exists in the fixture.
  var RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 40, 60, 80, 100];

  var TRACKS = TRACK_DEFS.map(function (d, i) {
    var id = "FxTrk" + ("0000" + i).slice(-4) + "FixtureOnly00";
    return {
      rank: RANKS[i],
      id: id,
      title: d[0],
      artist: d[1],
      image_url: artURI(d[2], d[3], d[4]),
      spotify_url: "https://open.spotify.com/track/" + id
    };
  });

  var BUILD_RESULT = {
    playlist_id: "5nIcEhMnLpQzVwXyRtK9Jd",
    playlist_url: "https://open.spotify.com/playlist/5nIcEhMnLpQzVwXyRtK9Jd",
    track_count: 214,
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
