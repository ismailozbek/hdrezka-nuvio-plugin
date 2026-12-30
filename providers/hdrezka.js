/*
 * HDRezka Nuvio scraper
 * Independent JavaScript adaptation of the publicly available HDRezka
 * CloudStream provider workflow. Original provider reference:
 * https://github.com/hexated/cloudstream-extensions-hexated/tree/master/HDrezkaProvider
 *
 * Nuvio supplies TMDB_API_KEY and SCRAPER_SETTINGS.
 */

const BASE = "https://rezka.ag";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function settings() {
  return (typeof SCRAPER_SETTINGS !== "undefined" && SCRAPER_SETTINGS) || {};
}
function headers(extra) {
  return Object.assign({
    "User-Agent": UA,
    "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
    "Referer": BASE + "/"
  }, extra || {});
}
function cookieHeader(cookieMap) {
  return Object.keys(cookieMap || {}).map(k => k + "=" + cookieMap[k]).join("; ");
}
function absorbCookies(res, jar) {
  // Nuvio's fetch polyfill may expose Set-Cookie as a combined header.
  let raw = "";
  try { raw = res.headers && res.headers.get ? (res.headers.get("set-cookie") || "") : ""; } catch (_) {}
  raw.split(/,(?=[^;,]+=)/).forEach(part => {
    const m = /^\s*([^=;,\s]+)=([^;]*)/.exec(part);
    if (m) jar[m[1]] = m[2];
  });
}
async function request(url, options, jar) {
  const opts = Object.assign({}, options || {});
  opts.headers = headers(opts.headers);
  if (jar && Object.keys(jar).length) opts.headers.Cookie = cookieHeader(jar);
  const res = await fetch(url, opts);
  if (jar) absorbCookies(res, jar);
  return res;
}
async function login(jar) {
  const s = settings();
  const email = String(s.email || "").trim();
  const password = String(s.password || "");
  if (!email || !password) return false;

  // HDRezka's login form is AJAX based. Login is attempted per invocation
  // because Android plugin contexts may not retain cookies between calls.
  const body = new URLSearchParams();
  body.append("login", email);
  body.append(" пароль", password);
  body.append("password", password);
  body.append("remember", "1");
  const res = await request(BASE + "/ajax/login/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest",
      "Referer": BASE + "/"
    },
    body: body.toString()
  }, jar);
  try {
    const data = await res.json();
    return !!(data && (data.success || data.status === "ok"));
  } catch (_) {
    return res.ok && Object.keys(jar).length > 0;
  }
}
function parseHtml(html) {
  return cheerio.load(html);
}
function abs(url) {
  if (!url) return "";
  try { return new URL(url, BASE).toString(); } catch (_) { return url; }
}
function text(el) { return el ? el.text().trim() : ""; }
function extractSearch($, el) {
  const item = $(el);
  const anchor = item.find("div.b-content__inline_item-link > a").first();
  const href = anchor.attr("href") || item.find("a").first().attr("href") || "";
  const title = text(anchor) || text(item.find("a").first());
  const poster = item.find("img").first().attr("src") || "";
  const isSeries = item.find("span.info").length > 0;
  return { title, url: abs(href), poster: abs(poster), type: isSeries ? "tv" : "movie" };
}
async function tmdbTitle(tmdbId, mediaType) {
  const key = (typeof TMDB_API_KEY !== "undefined" && TMDB_API_KEY) || "";
  if (!key) return null;
  const type = mediaType === "tv" || mediaType === "series" ? "tv" : "movie";
  const res = await fetch("https://api.themoviedb.org/3/" + type + "/" +
    encodeURIComponent(tmdbId) + "?api_key=" + encodeURIComponent(key) + "&language=ru-RU",
    { headers: { "User-Agent": UA } });
  if (!res.ok) return null;
  const d = await res.json();
  return {
    title: d.title || d.name || d.original_title || d.original_name || "",
    original: d.original_title || d.original_name || "",
    year: String((d.release_date || d.first_air_date || "").slice(0, 4)),
    type
  };
}
function decodeStream(data) {
  function combinations(chars, n) {
    let out = [""];
    for (let i = 0; i < n; i++) out = out.flatMap(x => chars.map(c => x + c));
    return out;
  }
  const trash = ["@", "#", "!", "^", "$"];
  const trashSet = combinations(trash, 2).concat(combinations(trash, 3));
  let value = String(data || "").replace(/#h/g, "").split("//_//").join("");
  for (const item of trashSet) {
    const encoded = (typeof btoa === "function")
      ? btoa(unescape(encodeURIComponent(item)))
      : "";
    if (encoded) value = value.split(encoded).join("");
  }
  try {
    return decodeURIComponent(escape(atob(value)));
  } catch (_) {
    try { return atob(value); } catch (e) { return ""; }
  }
}
function languageName(value) {
  if (value === "Русский") return "Russian";
  if (value === "Українська") return "Ukrainian";
  return value || "Unknown";
}
function qualityFromLabel(label) {
  const m = /(\d{3,4})p/i.exec(label || "");
  if (!m) return label || "Unknown";
  const n = Number(m[1]);
  return n >= 2160 ? "4K" : n + "p";
}
function parseSources(encoded, subtitle, title, translator, ref) {
  const streams = [];
  const decoded = decodeStream(encoded);
  decoded.split(",").forEach(group => {
    const qm = /\[([0-9]{3,4}p\s?\w*?)\]/i.exec(group);
    if (!qm) return;
    const q = qualityFromLabel(qm[1].trim());
    group.replace("[" + qm[1] + "]", "").split(" or ").forEach(raw => {
      const url = raw.trim();
      if (!/^https?:\/\//i.test(url)) return;
      streams.push({
        name: "HDRezka • " + translator + " • " + q,
        title: title + " • " + q,
        url,
        quality: q,
        headers: { "User-Agent": UA, "Referer": ref || BASE + "/", "Origin": BASE },
        behaviorHints: { notWebReady: true, proxyHeaders: { request: { "Referer": ref || BASE + "/", "Origin": BASE } } },
        subtitles: []
      });
    });
  });
  String(subtitle || "").split(",").forEach(part => {
    const m = /\[(.*)\]/.exec(part);
    if (!m) return;
    const url = part.replace("[" + m[1] + "]", "").trim();
    if (/^https?:\/\//i.test(url)) {
      streams.forEach(s => s.subtitles.push({ url, lang: languageName(m[1]), name: languageName(m[1]) }));
    }
  });
  return streams;
}
async function searchRezka(query, jar) {
  const url = BASE + "/search/?do=search&subaction=search&q=" + encodeURIComponent(query);
  const res = await request(url, {}, jar);
  if (!res.ok) return [];
  const $ = parseHtml(await res.text());
  return $("div.b-content__inline_items div.b-content__inline_item").toArray().map(el => extractSearch($, el)).filter(x => x.url);
}
async function loadPage(url, jar) {
  const res = await request(url, {}, jar);
  if (!res.ok) throw new Error("HDRezka page HTTP " + res.status);
  return parseHtml(await res.text());
}
function translatorList($) {
  return $("#translators-list li").toArray().map(el => {
    const li = $(el);
    return {
      name: text(li),
      id: li.attr("data-translator_id") || "",
      camrip: li.attr("data-camrip") || "",
      ads: li.attr("data-ads") || "",
      director: li.attr("data-director") || ""
    };
  }).filter(x => x.id);
}
async function getStreams(tmdbId, mediaType, season, episode) {
  try {
    const meta = await tmdbTitle(tmdbId, mediaType);
    if (!meta || !meta.title) {
      console.warn("[HDRezka] Could not resolve TMDB title; check TMDB_API_KEY.");
      return [];
    }
    const jar = {};
    await login(jar); // Optional credentials; public titles may work without login.
    const candidates = await searchRezka(meta.title, jar);
    const alt = meta.original && meta.original !== meta.title ? await searchRezka(meta.original, jar) : [];
    const all = candidates.concat(alt);
    const target = all.find(x => x.type === meta.type && (!meta.year || !x.title || x.title.includes(meta.year))) ||
      all.find(x => x.type === meta.type) || all[0];
    if (!target) return [];
    const $ = await loadPage(target.url, jar);
    const id = target.url.split("/").filter(Boolean).pop().split("-")[0];
    const favs = $("#ctrl_favs").attr("value") || "";
    const translators = translatorList($);
    if (!translators.length) {
      const script = $("script").toArray().find(el => ($(el).html() || "").includes("sof.tv.initCDNMoviesEvents("));
      if (!script) return [];
      const sourceText = $(script).html().split("false, {")[1]?.split("});")[0];
      if (!sourceText) return [];
      const source = JSON.parse("{" + sourceText + "}");
      return parseSources(source.streams, source.subtitle, meta.title, "Original", target.url);
    }

    const isTv = meta.type === "tv";
    const action = isTv ? "get_cdn_series" : "get_cdn_movie";
    let selectedTranslators = translators;
    const results = [];
    for (const tr of selectedTranslators.slice(0, 8)) {
      const form = new URLSearchParams();
      form.append("id", id);
      form.append("translator_id", tr.id);
      form.append("favs", favs);
      form.append("is_camrip", tr.camrip);
      form.append("is_ads", tr.ads);
      form.append("is_director", tr.director);
      if (isTv) {
        form.append("season", String(season || 1));
        form.append("episode", String(episode || 1));
      }
      form.append("action", isTv ? "get_stream" : "get_movie");
      const endpoint = isTv ? "/ajax/get_cdn_series/" : "/ajax/get_cdn_movie/";
      const res = await request(BASE + endpoint + "?t=" + Date.now(), {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
          "Referer": target.url
        },
        body: form.toString()
      }, jar);
      if (!res.ok) continue;
      let data;
      try { data = await res.json(); } catch (_) { continue; }
      if (data && data.url) {
        results.push(...parseSources(data.url, data.subtitle, meta.title, tr.name, target.url));
      }
    }
    const seen = new Set();
    return results.filter(s => {
      if (seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    }).sort((a,b) => qualityRank(b.quality)-qualityRank(a.quality));
  } catch (e) {
    console.error("[HDRezka] " + (e && e.message ? e.message : e));
    return [];
  }
}
function qualityRank(q) {
  const m = /(\d{3,4})p/.exec(q || "");
  if (q === "4K") return 2160;
  return m ? Number(m[1]) : 0;
}
function onSettings() {
  return [
    { type: "info", name: "Optional HDRezka login", description: "Most public titles may work without an account. Credentials are used for a login attempt during stream lookup." },
    { type: "text", id: "email", name: "Email / username", defaultValue: "" },
    { type: "text", id: "password", name: "Password", isPassword: true, defaultValue: "" }
  ];
}
async function onVerify(s) {
  const jar = {};
  const old = settings;
  // Verify supplied values without writing them to global settings.
  const email = String((s && s.email) || "").trim();
  const password = String((s && s.password) || "");
  if (!email || !password) return { ok: false, message: "Enter both email/username and password." };
  const body = new URLSearchParams();
  body.append("login", email);
  body.append("password", password);
  body.append("remember", "1");
  try {
    const res = await request(BASE + "/ajax/login/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" },
      body: body.toString()
    }, jar);
    const data = await res.json();
    return { ok: !!(data && (data.success || data.status === "ok")), message: data && data.message ? String(data.message) : "Login response received; cookie persistence will be checked during playback." };
  } catch (e) {
    return { ok: false, message: "Login check failed: " + String(e.message || e) };
  }
}
module.exports = { getStreams, onSettings, onVerify };
