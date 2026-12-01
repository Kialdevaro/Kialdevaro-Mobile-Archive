const fs = require("fs");
const path = require("path");

const DATA_PATH = path.join(__dirname, "..", "games.json");

const SEARCH_QUERIES = [
  "action rpg game",
  "racing game",
  "puzzle adventure"
];

function mapCategory(genre = "") {
  const g = genre.toLowerCase();
  if (g.includes("action") || g.includes("shooter") || g.includes("fighting")) return "Aksi";
  if (g.includes("racing") || g.includes("driving")) return "Balapan";
  if (g.includes("strategy") || g.includes("role")) return "Strategi";
  if (g.includes("puzzle") || g.includes("word") || g.includes("board")) return "Puzzle";
  return "Terbaru";
}

async function fetchAppStoreByQuery(term) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=software&limit=10`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const json = await res.json();
  return (json.results || []).map((item) => ({
    id: `ios-${item.trackId}`,
    title: item.trackName || "Tanpa Judul",
    developer: item.artistName || "Developer Resmi",
    category: mapCategory(item.primaryGenreName),
    icon: item.artworkUrl512 || item.artworkUrl100 || "",
    youtube_id: "",
    screenshots: Array.isArray(item.screenshotUrls) ? item.screenshotUrls.slice(0, 3) : [],
    summary: item.description ? item.description.slice(0, 260).replace(/\s+/g, " ").trim() + "..." : "Game mobile tersedia di toko aplikasi resmi.",
    playstore_url: "",
    appstore_url: item.trackViewUrl || ""
  }));
}

async function run() {
  let existing = [];
  if (fs.existsSync(DATA_PATH)) {
    existing = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
  }

  const mapById = new Map(existing.map((item) => [item.id, item]));
  let addedCount = 0;

  for (const q of SEARCH_QUERIES) {
    try {
      const items = await fetchAppStoreByQuery(q);
      for (const game of items) {
        if (!mapById.has(game.id)) {
          mapById.set(game.id, game);
          addedCount++;
        }
      }
    } catch (err) {
      console.error(`Gagal mengambil data untuk "${q}":`, err.message);
    }
  }

  const updated = Array.from(mapById.values());
  fs.writeFileSync(DATA_PATH, JSON.stringify(updated, null, 2) + "\n", "utf8");
  console.log(`Selesai. Total data: ${updated.length}, Item baru ditambahkan: ${addedCount}`);
}

run();
