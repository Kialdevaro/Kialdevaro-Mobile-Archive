const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.join(__dirname, "..");
const INDEX_PATH = path.join(ROOT_DIR, "index.json");
const LEGACY_DATA_PATH = path.join(ROOT_DIR, "games.json");
const STATE_PATH = path.join(__dirname, "batch-state.json");

// Kapasitas maksimal per file shard agar ukuran file tetap ringan meski deskripsi panjang
const SHARD_SIZE = 500;
const BATCH_SIZE = 8;
const MIN_DESCRIPTION_LENGTH = 80;

// Batas aman agar workflow GitHub Actions cepat selesai & tidak membebani API
const MAX_LOOKUP_PER_RUN = 40;
const LOOKUP_CHUNK_SIZE = 20;
const MAX_RUN_MS = 120000; // 2 menit

const SEARCH_QUERIES = [
  // Aksi, Shooter & Pertarungan
  "action game", "shooter game", "fps sniper", "battle royale", "fighting game",
  "arcade game", "zombie survival", "ninja samurai", "war combat", "hack and slash",
  "stickman game", "platformer game", "stealth action", "robot mech", "dungeon crawler",
  "bullet hell", "twin stick shooter", "beat em up", "martial arts", "sniper shooter",
  "tactical shooter", "alien shooter", "space shooter", "tank battle", "warship battle",
  "air combat", "superhero action", "parkour action", "arena brawler", "boss rush",

  // Balapan, Kendaraan & Olahraga
  "racing game", "car driving", "drift racing", "motorcycle bike", "truck simulator",
  "offroad 4x4", "flight simulator", "football soccer", "basketball game", "sports game",
  "skate parkour", "subway runner", "stunt driving", "formula race", "boat jet ski",
  "rally racing", "kart racing", "drag racing", "street racing", "bus simulator",
  "train simulator", "car tuning", "motocross", "bmx bike", "snowboard ski",
  "tennis game", "golf game", "baseball game", "bowling game", "boxing mma",

  // Strategi, RPG & Simulasi
  "strategy game", "role playing", "mmorpg", "anime rpg", "tower defense",
  "turn based rpg", "simulation game", "city builder", "tycoon game", "farming game",
  "life simulator", "idle clicker", "card battler", "rts strategy", "war strategy",
  "jrpg game", "tactical rpg", "action rpg", "roguelike game", "deckbuilder",
  "auto battler", "4x strategy", "kingdom builder", "medieval war", "naval strategy",
  "base building", "colony survival", "space exploration", "management sim", "business tycoon",
  "hospital tycoon", "airport simulator", "restaurant cooking", "hotel simulator", "aquarium zoo",

  // Puzzle, Board & Kasual Berkualitas
  "puzzle game", "match 3 puzzle", "block puzzle", "word puzzle", "brain teaser",
  "board game", "chess checkers", "card solitaire", "jigsaw puzzle", "sudoku logic",
  "physics puzzle", "escape room", "hidden object", "trivia quiz", "crossword",
  "mahjong game", "merge puzzle", "tile match", "number puzzle", "maze labyrinth",
  "pipe puzzle", "color sort", "memory game", "riddle detective", "spot the difference",

  // Petualangan, Cerita, Horor & Tema Khusus
  "adventure game", "mystery escape", "horror game", "open world", "sandbox game",
  "music rhythm", "fishing hunting", "pet virtual", "retro classic", "multiplayer pvp",
  "co-op game", "survival horror", "cyberpunk game", "steampunk game", "fantasy adventure",
  "pirate adventure", "post apocalyptic", "pixel art game", "indie adventure", "visual novel",
  "interactive story", "point and click", "crafting survival", "island survival", "cozy game",
  "monster tamer", "dragon rpg", "mythology game", "western cowboy", "detective mystery"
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

function cleanParagraphText(text = "") {
  return String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/★/g, "• ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildRichDescription(rawText = "", item = {}) {
  const cleanedDesc = cleanParagraphText(rawText);
  const cleanedReleaseNotes = cleanParagraphText(item.releaseNotes || "");
  const title = item.trackName || item.title || "Game ini";
  const dev = item.artistName || item.developer || "developer resminya";
  const genres = Array.isArray(item.genres) && item.genres.length > 0
    ? item.genres.join(", ")
    : (item.primaryGenreName || "App Store");

  const sections = [];

  if (cleanedDesc) {
    sections.push(cleanedDesc);
  } else {
    sections.push(
      `${title} adalah game resmi yang tersedia di Apple App Store yang dikembangkan atau diterbitkan oleh ${dev} dengan kategori ${genres}.`
    );
  }

  if (cleanedReleaseNotes && cleanedReleaseNotes.length >= 20) {
    sections.push(`Catatan Pembaruan Terbaru:\n${cleanedReleaseNotes}`);
  }

  return sections.join("\n\n").trim();
}

function formatPriceLabel(item = {}) {
  if (typeof item.price === "number") {
    if (item.price === 0) return "Gratis";
    const curr = item.currency || "USD";
    return `${curr} ${item.price}`;
  }
  return item.formattedPrice || "App Store";
}

function formatRatingLabel(item = {}) {
  if (typeof item.averageUserRating === "number" && item.averageUserRating > 0) {
    const count = typeof item.userRatingCount === "number"
      ? ` (${item.userRatingCount.toLocaleString("en-US")} ulasan)`
      : "";
    return `${item.averageUserRating.toFixed(1)}/5${count}`;
  }
  return "";
}

function isQualityGame(item, richDescription) {
  if (!item || !item.trackId || !item.trackName) return false;
  const genres = Array.isArray(item.genres) ? item.genres : [item.primaryGenreName || ""];
  const isGameGenre = item.primaryGenreId === 6014 || genres.some((g) => String(g).toLowerCase().includes("game"));
  if (!isGameGenre) return false;
  if (!item.artworkUrl512 && !item.artworkUrl100) return false;
  if (!richDescription || richDescription.length < MIN_DESCRIPTION_LENGTH) return false;
  return true;
}

async function fetchAppStoreGames(term) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=software&entity=software&genreId=6014&limit=100`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return [];
  const json = await res.json();

  const mapped = [];
  for (const item of json.results || []) {
    const genres = Array.isArray(item.genres) ? item.genres : [item.primaryGenreName || ""];
    const richDescription = buildRichDescription(item.description, item);
    if (!isQualityGame(item, richDescription)) continue;

    const screenshots = Array.isArray(item.screenshotUrls) ? item.screenshotUrls.slice(0, 4) : [];

    mapped.push({
      id: `ios-${item.trackId}`,
      title: item.trackName || "Tanpa Judul",
      developer: item.artistName || "Developer Tercatat",
      category: mapCategory(genres),
      genres,
      version: item.version || "",
      price: formatPriceLabel(item),
      rating: formatRatingLabel(item),
      release_notes: cleanParagraphText(item.releaseNotes || ""),
      icon: item.artworkUrl512 || item.artworkUrl100 || "",
      youtube_id: "",
      screenshots,
      summary: richDescription,
      description: richDescription,
      playstore_url: "",
      appstore_url: item.trackViewUrl || "",
      lookup_checked: false
    });
  }

  return mapped;
}

async function enrichWithLookup(mapById, startTimeMs) {
  const candidates = [];

  for (const game of mapById.values()) {
    if (!game || !game.id || !game.id.startsWith("ios-")) continue;
    if (game.lookup_checked) continue;

    const currentDesc = game.description || game.summary || "";
    const looksShortOrTruncated = currentDesc.length < 320 || currentDesc.endsWith("...");
    if (looksShortOrTruncated) {
      const numericId = game.id.replace("ios-", "");
      if (/^\d+$/.test(numericId)) {
        candidates.push({ game, numericId });
      }
    }

    if (candidates.length >= MAX_LOOKUP_PER_RUN) break;
  }

  if (candidates.length === 0) return 0;

  let enrichedCount = 0;

  for (let i = 0; i < candidates.length; i += LOOKUP_CHUNK_SIZE) {
    if (Date.now() - startTimeMs > MAX_RUN_MS) {
      console.log("Batas waktu aman lookup tercapai, melanjutkan di putaran berikutnya.");
      break;
    }

    const chunk = candidates.slice(i, i + LOOKUP_CHUNK_SIZE);
    const idsParam = chunk.map((c) => c.numericId).join(",");
    const url = `https://itunes.apple.com/lookup?id=${idsParam}`;

    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const json = await res.json();
      const lookupMap = new Map();

      for (const item of json.results || []) {
        if (item && item.trackId) {
          lookupMap.set(String(item.trackId), item);
        }
      }

      for (const entry of chunk) {
        entry.game.lookup_checked = true;
        const found = lookupMap.get(entry.numericId);
        if (!found || !found.description) continue;

        const richDesc = buildRichDescription(found.description, found);
        const oldDesc = entry.game.description || entry.game.summary || "";
        if (richDesc && richDesc.length > oldDesc.length) {
          entry.game.description = richDesc;
          entry.game.summary = richDesc;
          entry.game.updated_at = new Date().toISOString();
          enrichedCount++;
        }
        if (found.releaseNotes && !entry.game.release_notes) {
          entry.game.release_notes = cleanParagraphText(found.releaseNotes);
          entry.game.updated_at = new Date().toISOString();
        }
        if (found.version && !entry.game.version) {
          entry.game.version = found.version;
          entry.game.updated_at = new Date().toISOString();
        }
      }

      await new Promise((r) => setTimeout(r, 400));
    } catch (err) {
      console.error("Gagal lookup batch:", err.message);
    }
  }

  return enrichedCount;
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
  const loadedFiles = new Set();

  const indexData = readJsonSafe(INDEX_PATH, null);
  if (indexData && Array.isArray(indexData.shards)) {
    for (const shardFile of indexData.shards) {
      const shardPath = path.join(ROOT_DIR, shardFile);
      if (loadedFiles.has(shardPath)) continue;
      loadedFiles.add(shardPath);
      const list = readJsonSafe(shardPath, []);
      if (Array.isArray(list)) collected.push(...list);
    }
  }

  const rootFiles = fs.readdirSync(ROOT_DIR);
  for (const fname of rootFiles) {
    if (/^games-\d+\.json$/.test(fname)) {
      const shardPath = path.join(ROOT_DIR, fname);
      if (loadedFiles.has(shardPath)) continue;
      loadedFiles.add(shardPath);
      const list = readJsonSafe(shardPath, []);
      if (Array.isArray(list)) collected.push(...list);
    }
  }

  const legacyList = readJsonSafe(LEGACY_DATA_PATH, []);
  if (Array.isArray(legacyList)) collected.push(...legacyList);

  return collected;
}

function sortGamesNewestFirst(games) {
  return [...games].sort((a, b) => {
    const timeA = Date.parse((a && (a.updated_at || a.added_at)) || 0) || 0;
    const timeB = Date.parse((b && (b.updated_at || b.added_at)) || 0) || 0;
    if (timeB !== timeA) return timeB - timeA;
    const numA = Number(String((a && a.id) || "").replace(/\D+/g, "")) || 0;
    const numB = Number(String((b && b.id) || "").replace(/\D+/g, "")) || 0;
    return numB - numA;
  });
}

function loadState() {
  const parsed = readJsonSafe(STATE_PATH, { cursor: 0 });
  return typeof parsed.cursor === "number" ? parsed.cursor : 0;
}

function saveState(nextCursor) {
  fs.writeFileSync(
    STATE_PATH,
    JSON.stringify({ cursor: nextCursor, last_run: new Date().toISOString() }, null, 2) + "\n",
    "utf8"
  );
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
  const startTimeMs = Date.now();
  const existing = loadExistingGames();
  const mapById = new Map();

  existing.forEach((item, index) => {
    if (!item || !item.id) return;
    if (!mapById.has(item.id)) {
      const fallbackMs = Date.now() - ((existing.length - index) * 1000);
      const fallbackIso = new Date(fallbackMs).toISOString();
      mapById.set(item.id, {
        added_at: fallbackIso,
        updated_at: fallbackIso,
        ...item
      });
    }
  });

  const uniqueQueries = Array.from(new Set(SEARCH_QUERIES));
  const cursor = loadState() % uniqueQueries.length;
  const batchQueries = [];
  for (let i = 0; i < BATCH_SIZE; i++) {
    batchQueries.push(uniqueQueries[(cursor + i) % uniqueQueries.length]);
  }

  let addedCount = 0;
  let updatedCount = 0;

  for (const term of batchQueries) {
    if (Date.now() - startTimeMs > MAX_RUN_MS) {
      console.log("Batas waktu aman pencarian tercapai, menyimpan progres.");
      break;
    }

    try {
      const items = await fetchAppStoreGames(term);
      for (const game of items) {
        const nowIso = new Date().toISOString();
        if (!mapById.has(game.id)) {
          mapById.set(game.id, {
            ...game,
            added_at: nowIso,
            updated_at: nowIso
          });
          addedCount++;
        } else {
          const old = mapById.get(game.id);
          let changed = false;

          if (old.category === "Terbaru" && game.category !== "Terbaru") {
            old.category = game.category;
            changed = true;
          }

          const oldDesc = old.description || old.summary || "";
          const newDesc = game.description || game.summary || "";
          if (newDesc && (newDesc.length > oldDesc.length || (!oldDesc.includes("\n") && newDesc.includes("\n")))) {
            old.summary = newDesc;
            old.description = newDesc;
            changed = true;
          } else if (!old.description && old.summary) {
            old.description = old.summary;
          }

          if (game.version && game.version !== old.version) {
            old.version = game.version;
            changed = true;
          }
          if (game.price && game.price !== old.price) {
            old.price = game.price;
            changed = true;
          }
          if (game.rating && game.rating !== old.rating) {
            old.rating = game.rating;
            changed = true;
          }
          if (game.release_notes && (!old.release_notes || game.release_notes.length > old.release_notes.length)) {
            old.release_notes = game.release_notes;
            changed = true;
          }

          if ((!old.screenshots || old.screenshots.length === 0) && Array.isArray(game.screenshots) && game.screenshots.length > 0) {
            old.screenshots = game.screenshots;
            changed = true;
          }

          if (typeof old.lookup_checked !== "boolean") {
            old.lookup_checked = false;
          }

          if (changed) {
            old.added_at = old.added_at || nowIso;
            old.updated_at = nowIso;
            updatedCount++;
          }
        }
      }
      await new Promise((r) => setTimeout(r, 350));
    } catch (err) {
      console.error(`Gagal mengambil "${term}":`, err.message);
    }
  }

  const enrichedCount = await enrichWithLookup(mapById, startTimeMs);

  const allGames = sortGamesNewestFirst(Array.from(mapById.values()));
  const shardNames = writeShards(allGames);

  const nextCursor = (cursor + BATCH_SIZE) % uniqueQueries.length;
  saveState(nextCursor);

  console.log(
    `Selesai. Total: ${allGames.length}, Baru: ${addedCount}, Diperbarui: ${updatedCount}, Lookup diperkaya: ${enrichedCount}, Shards (${shardNames.join(", ")}), Cursor berikutnya: ${nextCursor}`
  );
}

run();
