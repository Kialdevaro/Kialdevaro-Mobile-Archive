const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.join(__dirname, "..");
const INDEX_PATH = path.join(ROOT_DIR, "index.json");
const LEGACY_DATA_PATH = path.join(ROOT_DIR, "games.json");
const STATE_PATH = path.join(__dirname, "batch-state.json");

// Kapasitas maksimal per file shard agar ukuran file tetap ringan
const SHARD_SIZE = 1000;
const BATCH_SIZE = 8;

const SEARCH_QUERIES = [
  "action game", "shooter game", "fps sniper", "battle royale", "fighting game",
  "arcade game", "zombie survival", "ninja samurai", "war combat", "hack and slash",
  "stickman game", "platformer game", "stealth action", "robot mech", "dungeon crawler",
  "racing game", "car driving", "drift racing", "motorcycle bike", "truck simulator",
  "offroad 4x4", "flight simulator", "football soccer", "basketball game", "sports game",
  "skate parkour", "subway runner", "stunt driving", "formula race", "boat jet ski",
  "strategy game", "role playing", "mmorpg", "anime rpg", "tower defense",
  "turn based rpg", "simulation game", "city builder", "tycoon game", "farming game",
  "life simulator", "idle clicker", "card battler", "rts strategy", "war strategy",
  "puzzle game", "match 3 puzzle", "block puzzle", "word puzzle", "brain teaser",
  "board game", "chess checkers", "card solitaire", "adventure game", "mystery escape",
  "horror game", "open world", "sandbox game", "music rhythm", "fishing hunting",
  "cooking restaurant", "pet virtual", "retro classic", "multiplayer pvp", "co-op game"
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
  return text
    .replace(/★/g, "• ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchAppStoreGames(term) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=software&entity=software&genreId=6014&limit=100`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const json = await res.json();

  return (json.results || []).map((item) => {
    const genres = Array.isArray(item.genres) ? item.genres : [item.primaryGenreName || ""];
    const screenshots = Array.isArray(item.screenshotUrls) ? item.screenshotUrls.slice(0, 3) : [];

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

function readJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function loadExistingGames() {
  const collected = [];

  const indexData = readJsonSafe(INDEX_PATH, null);
  if (indexData && Array.isArray(indexData.shards)) {
    for (const shardFile of indexData.shards) {
      const shardPath = path.join(ROOT_DIR, shardFile);
      const list = readJsonSafe(shardPath, []);
      if (Array.isArray(list)) collected.push(...list);
    }
  }

  const rootFiles = fs.readdirSync(ROOT_DIR);
  for (const fname of rootFiles) {
    if (/^games-\d+\.json$/.test(fname)) {
      const list = readJsonSafe(path.join(ROOT_DIR, fname), []);
      if (Array.isArray(list)) collected.push(...list);
    }
  }

  const legacyList = readJsonSafe(LEGACY_DATA_PATH, []);
  if (Array.isArray(legacyList)) collected.push(...legacyList);

  return collected;
}

function loadState() {
  const parsed = readJsonSafe(STATE_PATH, { cursor: 0 });
  return typeof parsed.cursor === "number" ? parsed.cursor : 0;
}

function saveState(nextCursor) {
  fs.writeFileSync(STATE_PATH, JSON.stringify({ cursor: nextCursor }, null, 2) + "\n", "utf8");
}

function writeShards(allGames) {
  const shardNames = [];
  const totalShards = Math.max(1, Math.ceil(allGames.length / SHARD_SIZE));

  for (let i = 0; i < totalShards; i++) {
    const start = i * SHARD_SIZE;
    const chunk = allGames.slice(start, start + SHARD_SIZE);
    const shardName = `games-${i + 1}.json`;
    fs.writeFileSync(
      path.join(ROOT_DIR, shardName),
      JSON.stringify(chunk, null, 2) + "\n",
      "utf8"
    );
    shardNames.push(shardName);
  }

  for (const fname of fs.readdirSync(ROOT_DIR)) {
    if (/^games-\d+\.json$/.test(fname) && !shardNames.includes(fname)) {
      fs.unlinkSync(path.join(ROOT_DIR, fname));
    }
  }

  const indexPayload = {
    total_games: allGames.length,
    shard_size: SHARD_SIZE,
    shards: shardNames,
    updated_at: new Date().toISOString()
  };

  fs.writeFileSync(INDEX_PATH, JSON.stringify(indexPayload, null, 2) + "\n", "utf8");
  return shardNames;
}

async function run() {
  const existing = loadExistingGames();
  const mapById = new Map();

  for (const item of existing) {
    if (!item || !item.id) continue;
    if (!mapById.has(item.id)) {
      mapById.set(item.id, item);
    }
  }

  const cursor = loadState() % SEARCH_QUERIES.length;
  const batchQueries = [];
  for (let i = 0; i < BATCH_SIZE; i++) {
    batchQueries.push(SEARCH_QUERIES[(cursor + i) % SEARCH_QUERIES.length]);
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const term of batchQueries) {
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
          if (game.summary && (!old.summary || game.summary.length > old.summary.length)) {
            old.summary = game.summary;
            updatedCount++;
          }
          if ((!old.screenshots || old.screenshots.length === 0) && Array.isArray(game.screenshots) && game.screenshots.length > 0) {
            old.screenshots = game.screenshots;
          }
        }
      }
      await new Promise((r) => setTimeout(r, 350));
    } catch (err) {
      console.error(`Gagal mengambil "${term}":`, err.message);
    }
  }

  const allGames = Array.from(mapById.values());
  const shardNames = writeShards(allGames);

  const nextCursor = (cursor + BATCH_SIZE) % SEARCH_QUERIES.length;
  saveState(nextCursor);

  console.log(`Selesai. Total: ${allGames.length}, Baru: ${addedCount}, Deskripsi diperbarui: ${updatedCount}, Shards (${shardNames.join(", ")}), Cursor berikutnya: ${nextCursor}`);
}

run();
