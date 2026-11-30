const videoCache = new Map();
let innertubePromise = null;

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function parseDurationSeconds(item, durationText) {
  if (typeof item?.duration?.seconds === "number") return item.duration.seconds;
  if (typeof item?.duration === "number") return item.duration;
  if (typeof item?.length_seconds === "number") return item.length_seconds;

  const text = String(durationText || "").trim();
  if (!text) return null;
  const parts = text.split(":").map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return null;
}

function scoreVideo(title, query, durationSec, trackDurationSec) {
  const t = String(title || "").toLowerCase();
  let score = 0;
  if (t.includes("official music video") || t.includes("official video")) score += 40;
  if (t.includes("music video")) score += 25;
  if (t.includes("4k") || t.includes("2160") || t.includes("uhd")) score += 18;
  if (t.includes("1080") || t.includes("hd")) score += 8;
  if (t.includes("official audio")) score += 10;
  if (t.includes("lyrics") || t.includes("lyric video")) score += 8;
  if (t.includes("visualizer") || t.includes("audio")) score += 4;
  if (t.includes("live") || t.includes("performance")) score -= 12;
  if (t.includes("cover") || t.includes("remix") || t.includes("nightcore")) score -= 20;
  if (t.includes("reaction") || t.includes("karaoke") || t.includes("sped up")) score -= 40;
  if (t.includes("short") || t.includes("#shorts")) score -= 25;

  const tokens = String(query || "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
  for (const token of tokens) {
    if (t.includes(token)) score += 3;
  }

  // Duration closeness is the biggest sync signal
  if (durationSec && trackDurationSec) {
    const delta = durationSec - trackDurationSec;
    const abs = Math.abs(delta);
    if (abs <= 3) score += 45;
    else if (abs <= 8) score += 30;
    else if (abs <= 15) score += 18;
    else if (abs <= 30) score += 8;
    else if (abs <= 45 && delta > 0) score += 4; // likely music-video intro
    else if (abs > 90) score -= 25;
  }

  return score;
}

function estimateIntroMs(durationSec, trackDurationSec) {
  if (!durationSec || !trackDurationSec) return 0;
  const deltaSec = durationSec - trackDurationSec;
  // Music videos often start with a short silent/logo intro before the song
  if (deltaSec >= 2 && deltaSec <= 45) {
    return Math.round(deltaSec * 1000);
  }
  return 0;
}

function textOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value.text === "string") return value.text;
  if (Array.isArray(value.runs)) return value.runs.map((r) => r.text).join("");
  if (typeof value.toString === "function") {
    const asText = value.toString();
    if (asText && asText !== "[object Object]") return asText;
  }
  return "";
}

function normalizeVideo(item, query, trackDurationSec) {
  const id =
    item?.id ||
    item?.video_id ||
    item?.content_id ||
    item?.on_response_received_endpoints?.[0]?.payload?.videoId ||
    null;
  const title = textOf(item?.title) || textOf(item?.metadata?.title);
  if (!id || !title) return null;

  const durationText = textOf(item?.duration) || textOf(item?.length_text) || "";
  const durationSec = parseDurationSeconds(item, durationText);

  return {
    id: String(id),
    title: String(title),
    durationText,
    durationSec,
    introMs: estimateIntroMs(durationSec, trackDurationSec),
    channel:
      textOf(item?.author?.name) ||
      textOf(item?.channel?.name) ||
      textOf(item?.short_byline_text) ||
      "",
    score: scoreVideo(title, query, durationSec, trackDurationSec),
  };
}

async function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = (async () => {
      const { Innertube, Log } = await import("youtubei.js");
      if (Log?.setLevel) {
        Log.setLevel(Log.Level?.NONE ?? 0);
      }
      return Innertube.create();
    })().catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

async function searchWithYoutubei(query, trackDurationSec) {
  const yt = await getInnertube();
  const results = await yt.search(query, { type: "video" });
  const candidates = [
    ...(results.videos || []),
    ...(results.results || []),
  ];

  const videos = [];
  for (const item of candidates) {
    const video = normalizeVideo(item, query, trackDurationSec);
    if (video) videos.push(video);
  }
  return videos;
}

async function searchViaHtml(query, trackDurationSec) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAQ%253D%253D`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
  if (!res.ok) throw new Error(`YouTube HTML search failed (${res.status})`);
  const html = await res.text();

  const videos = [];
  const seen = new Set();
  const pattern =
    /"videoId":"([a-zA-Z0-9_-]{11})".*?"title":\{"runs":\[\{"text":"(.*?)"\}/g;
  let match;
  while ((match = pattern.exec(html)) && videos.length < 12) {
    const id = match[1];
    const title = match[2]
      .replace(/\\u0026/g, "&")
      .replace(/\\"/g, '"')
      .replace(/\\\//g, "/");
    if (seen.has(id)) continue;
    seen.add(id);
    videos.push({
      id,
      title,
      durationText: "",
      durationSec: null,
      introMs: 0,
      channel: "",
      score: scoreVideo(title, query, null, trackDurationSec),
    });
  }
  return videos;
}

async function searchMusicVideos(rawQuery, trackId, durationMs) {
  const query = String(rawQuery || "").trim();
  if (!query) return [];

  const trackDurationSec = durationMs ? Math.round(Number(durationMs) / 1000) : null;
  const cacheKey = `${trackId || query.toLowerCase()}:${trackDurationSec || 0}`;
  if (videoCache.has(cacheKey)) {
    // Keep best-first order for sync; only shuffle lower-ranked alternates
    const cached = videoCache.get(cacheKey);
    return cached;
  }

  const searches = [
    `${query} official music video`,
    `${query} music video`,
    `${query} official audio`,
    query,
  ];

  let collected = [];
  let lastError = null;

  for (const searchQuery of searches) {
    try {
      const batch = await searchWithYoutubei(searchQuery, trackDurationSec);
      collected = collected.concat(batch);
      if (collected.length >= 10) break;
    } catch (err) {
      lastError = err;
    }
  }

  if (collected.length < 3) {
    try {
      const htmlBatch = await searchViaHtml(
        `${query} official music video`,
        trackDurationSec
      );
      collected = collected.concat(htmlBatch);
    } catch (err) {
      lastError = lastError || err;
    }
  }

  if (!collected.length && lastError) {
    throw lastError;
  }

  const byId = new Map();
  for (const video of collected) {
    if (!byId.has(video.id) || byId.get(video.id).score < video.score) {
      byId.set(video.id, video);
    }
  }

  const ranked = [...byId.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);

  // Best sync candidate first, then a light shuffle of the rest for variety
  const top = ranked.slice(0, 1);
  const rest = shuffle(ranked.slice(1));
  const pool = top.concat(rest);

  videoCache.set(cacheKey, pool);
  return pool;
}

module.exports = { searchMusicVideos };
