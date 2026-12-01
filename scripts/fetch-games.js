const fs = require("fs");
const path = require("path");

const DATA_PATH = path.join(__dirname, "..", "games.json");

const SEARCH_QUERIES = [
  "action game",
  "shooter game",
  "fighting game",
  "racing game",
  "car driving game",
  "strategy game",
  "role playing game",
  "rpg adventure",
  "puzzle game",
  "board card game",
  "simulation game",
  "sports game",
  "arcade classic",
  "open world game",
  "survival game"
];

function mapCategory(genres = []) {
  const joined = genres.join(" ").toLowerCase();
  if (joined.includes("action") || joined.includes("shooter") || joined.includes("fighting") || joined.includes("arcade")) {
    return "Aksi";
  }
  if (joined.includes("racing") || joined.includes("driving") || joined.includes("sports")) {
    return "Balapan";
  }
  if (joined.includes("strategy") || joined.includes("role") || joined.includes("simulation") || joined.includes("adventure")) {
    return "Strategi";
  }
  if (joined.includes("puzzle") || joined.includes("board") || joined.includes("card") || joined.includes("word") || joined.includes("trivia")) {
    return "Puzzle";
  }
  return "Terbaru";
}

function cleanSummary(text = "") {
  if (!text) return "Game resmi tersedia di Apple App Store.";
  const cleaned = text.replace(/\s+/g, " ").trim();
  return cleaned.length > 280 ? cleaned.slice(0, 277) + "..." : cleaned;
}

async function fetchAppStoreGames(term) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=software&entity=software&genreId=6014&limit=25`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const json = await res.json();

  return (json.results || []).map((item) => {
    const genres = Array.isArray(item.genres) ? item.genres : [item.primaryGenreName || ""];
    const screenshots = Array.isArray(item.screenshotUrls) ? item.screenshotUrls.slice(0, 4) : [];

    return {
      id: `ios-${item.trackId}`,
      title: item.trackName || "Tanpa Judul",
      developer: item.artistName || "Developer Resmi",
      category: mapCategory(genres),
      icon: item.artworkUrl512 || item.artworkUrl100 || "",
      youtube_id: "",
      screenshots,
      summary: cleanSummary(item.description),
      playstore_url: "",
      appstore_url: item.trackViewUrl || ""
    };
  });
}

async function run() {
  let existing = [];
  if (fs.existsSync(DATA_PATH)) {
    try {
      existing = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    } catch {
      existing = [];
    }
  }

  const mapById = new Map(existing.map((item) => [item.id, item]));
  let addedCount = 0;

  for (const term of SEARCH_QUERIES) {
    try {
      const items = await fetchAppStoreGames(term);
      for (const game of items) {
        if (!mapById.has(game.id)) {
          mapById.set(game.id, game);
          addedCount++;
        } else {
          const old = mapById.get(game.id);
          if (old.category === "Terbaru" && game.category !== "Terbaru") {
            old.category = game.category;
          }
        }
      }
      await new Promise((r) => setTimeout(r, 400));
    } catch (err) {
      console.error(`Gagal mengambil "${term}":`, err.message);
    }
  }

  const updated = Array.from(mapById.values());
  fs.writeFileSync(DATA_PATH, JSON.stringify(updated, null, 2) + "\n", "utf8");
  console.log(`Selesai. Total game App Store: ${updated.length}, Baru ditambahkan: ${addedCount}`);
}

run();
