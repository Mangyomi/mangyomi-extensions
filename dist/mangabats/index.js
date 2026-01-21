var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// lib/core/BaseSource.js
var require_BaseSource = __commonJS({
  "lib/core/BaseSource.js"(exports2, module2) {
    function delay(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }
    function normalizeSlug(slug) {
      return slug.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[—–]/g, "-");
    }
    function parseHTMLDoc(html) {
      const globalParseHTML = typeof parseHTML !== "undefined" ? parseHTML : null;
      if (globalParseHTML) {
        return globalParseHTML(html);
      }
      const parser = new DOMParser();
      return parser.parseFromString(html, "text/html");
    }
    function fixUrl(url, baseUrl) {
      if (!url)
        return "";
      if (url.startsWith("//"))
        return "https:" + url;
      if (url.startsWith("/"))
        return baseUrl + url;
      return url;
    }
    var AD_URL_PATTERNS = [
      "doubleclick",
      "googlesyndication",
      "adservice",
      "amazon-adsystem",
      "ads.",
      "banner",
      "soulmate",
      "webnovel",
      "dating",
      "betting",
      "casino"
    ];
    function isAdUrl(url) {
      const lower = url.toLowerCase();
      return AD_URL_PATTERNS.some((pattern) => lower.includes(pattern));
    }
    var AD_CONTENT_PATTERNS = [
      "advertisement",
      "sponsor",
      "promoted",
      "soulmate",
      "dating"
    ];
    function isAdElement(el) {
      const html = el.innerHTML?.toLowerCase() || "";
      const className = el.className?.toLowerCase() || "";
      if (className.includes("ad"))
        return true;
      return AD_CONTENT_PATTERNS.some((pattern) => html.includes(pattern));
    }
    function createRateLimiter(minInterval = 600) {
      let lastRequestTime = 0;
      return {
        async wait() {
          const now = Date.now();
          const timeSinceLast = now - lastRequestTime;
          if (timeSinceLast < minInterval) {
            await delay(minInterval - timeSinceLast);
          }
          lastRequestTime = Date.now();
        }
      };
    }
    module2.exports = {
      // Utilities
      delay,
      normalizeSlug,
      parseHTMLDoc,
      fixUrl,
      // Ad filtering
      AD_URL_PATTERNS,
      AD_CONTENT_PATTERNS,
      isAdUrl,
      isAdElement,
      // Rate limiting
      createRateLimiter
    };
  }
});

// lib/themes/MangaBox/MangaBoxBase.js
var require_MangaBoxBase = __commonJS({
  "lib/themes/MangaBox/MangaBoxBase.js"(exports2, module2) {
    var { delay, normalizeSlug, parseHTMLDoc, fixUrl, createRateLimiter } = require_BaseSource();
    var DEFAULT_CONFIG = {
      // Required - must be overridden
      baseUrl: "",
      name: "MangaBox",
      id: "mangabox",
      // Rate limiting
      rateLimit: 600,
      // Image server (for getMangaCover fast path)
      coverServer: "https://img-r1.2xstorage.com/thumb",
      // Tachiyomi source names this extension maps to
      tachiyomiNames: [],
      // Has JSON chapter API? (only some sites)
      hasChapterApi: true
    };
    var DEFAULT_SELECTORS = {
      mangaItem: ".list-comic-item-wrap, .list-truyen-item-wrap, .story_item, .content-genres-item",
      mangaLink: '.list-story-item, a[href*="/manga/"]',
      mangaTitle: "h3 a",
      mangaCover: "img",
      slugPattern: /\/manga\/([^\/\?]+)/,
      nextPage: ".page_last, a.page_blue.page_last, a.page_blue:not(.page_last)",
      infoContainer: ".manga-info-text, .story-info-right",
      detailTitle: "h1",
      detailCover: ".manga-info-pic img, .story-info-left img, .info-image img",
      chapterList: ".chapter-list, .row-content-chapter",
      chapterLink: ".chapter-list a, .row-content-chapter a, a.chapter-name",
      chapterDate: ".chapter-time, span[title], .chapter-time-text",
      readerContainer: ".container-chapter-reader, .vung-doc, #vungdoc",
      detailDescription: '#panel-story-info-description, #noidungm, .panel-story-info-description, [itemprop="description"]'
    };
    var DEFAULT_HEADERS = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
      "Cache-Control": "no-cache",
      "Pragma": "no-cache",
      "Sec-Fetch-Dest": "document",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-User": "?1",
      "Sec-Ch-Ua": '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
      "Sec-Ch-Ua-Mobile": "?0",
      "Sec-Ch-Ua-Platform": '"Windows"',
      "Upgrade-Insecure-Requests": "1"
    };
    var FILTER_GRID = {
      "newest-all": 1,
      "newest-completed": 2,
      "newest-ongoing": 3,
      "latest-all": 4,
      "latest-completed": 5,
      "latest-ongoing": 6,
      "topread-all": 7,
      "topread-completed": 8,
      "topread-ongoing": 9
    };
    var DEFAULT_GENRES = [
      { value: "all", label: "All Genres" },
      { value: "action", label: "Action" },
      { value: "adventure", label: "Adventure" },
      { value: "comedy", label: "Comedy" },
      { value: "drama", label: "Drama" },
      { value: "fantasy", label: "Fantasy" },
      { value: "harem", label: "Harem" },
      { value: "historical", label: "Historical" },
      { value: "horror", label: "Horror" },
      { value: "isekai", label: "Isekai" },
      { value: "josei", label: "Josei" },
      { value: "martial-arts", label: "Martial Arts" },
      { value: "mature", label: "Mature" },
      { value: "mystery", label: "Mystery" },
      { value: "psychological", label: "Psychological" },
      { value: "romance", label: "Romance" },
      { value: "school-life", label: "School Life" },
      { value: "sci-fi", label: "Sci-Fi" },
      { value: "seinen", label: "Seinen" },
      { value: "shoujo", label: "Shoujo" },
      { value: "shounen", label: "Shounen" },
      { value: "slice-of-life", label: "Slice of Life" },
      { value: "sports", label: "Sports" },
      { value: "supernatural", label: "Supernatural" },
      { value: "tragedy", label: "Tragedy" },
      { value: "webtoons", label: "Webtoons" }
    ];
    var GENRE_BLOCKLIST = [
      "login",
      "register",
      "log in",
      "sign up",
      "rate",
      "vote",
      "upvote",
      "downvote",
      "home",
      "manga list",
      "new release",
      "latest updates",
      "hot manga",
      "best",
      "newest",
      "oldest",
      "weekly",
      "monthly",
      "all",
      "surprised",
      "angry",
      "sad",
      "funny",
      "love",
      "open toraka.com",
      "learn more"
    ];
    function createMangaBoxSource2(config) {
      const cfg = { ...DEFAULT_CONFIG, ...config };
      const selectors = { ...DEFAULT_SELECTORS, ...config.selectors };
      const rateLimiter = createRateLimiter(cfg.rateLimit);
      async function fetchPage(url, retries = 2) {
        await rateLimiter.wait();
        try {
          const response = await browserFetch(url);
          if (response.status === 429) {
            if (retries > 0) {
              console.warn(`[${cfg.name}] Rate limited, waiting...`);
              await delay(2e3 + Math.random() * 1e3);
              return fetchPage(url, retries - 1);
            }
            throw new Error("HTTP 429: Rate Limit Exceeded");
          }
          if (!response.ok) {
            throw new Error(`HTTP ${response.status} fetching ${url}`);
          }
          return response.text();
        } catch (error) {
          if (error.cause?.code === "ECONNRESET" && retries > 0) {
            await delay(1e3);
            return fetchPage(url, retries - 1);
          }
          throw error;
        }
      }
      function routeMangaUrl(mangaId) {
        let cleanId = mangaId;
        if (!mangaId.startsWith("http")) {
          if (cleanId.startsWith("/"))
            cleanId = cleanId.substring(1);
          if (cleanId.startsWith("manga/"))
            cleanId = cleanId.replace("manga/", "");
        }
        if (mangaId.startsWith("http")) {
          let url = mangaId;
          if (url.includes("readmanganato.com") || url.includes("manganelo.com") || url.includes("manganato.com")) {
            url = url.replace(/https?:\/\/(readmanganato\.com|manganelo\.com|manganato\.com)/, "https://chapmanganato.to");
          }
          return { url, cleanId, isManganato: false };
        } else if (cleanId.match(/^manga-[a-z0-9]+$/i)) {
          return { url: `https://chapmanganato.to/${cleanId}`, cleanId, isManganato: true };
        }
        return { url: `${cfg.baseUrl}/manga/${cleanId}`, cleanId, isManganato: false };
      }
      function parseMangaList(doc) {
        const items = [];
        const mangaItems = doc.querySelectorAll(selectors.mangaItem);
        for (const item of mangaItems) {
          try {
            const itemHtml = item.innerHTML?.toLowerCase() || "";
            if (itemHtml.includes("advertisement") || itemHtml.includes("sponsor") || itemHtml.includes("soulmate"))
              continue;
            const linkEl = item.querySelector(".list-story-item") || item.querySelector(selectors.mangaLink) || item.querySelector("a");
            if (!linkEl)
              continue;
            const url = linkEl.href || linkEl.getAttribute("href") || "";
            const match = url.match(selectors.slugPattern);
            if (!match)
              continue;
            const id = match[1];
            const titleEl = item.querySelector(selectors.mangaTitle);
            const imgEl = item.querySelector(selectors.mangaCover);
            const title = titleEl?.textContent?.trim() || linkEl.getAttribute("title") || imgEl?.alt || "";
            if (!title || title.length < 2)
              continue;
            let coverUrl = imgEl?.src || imgEl?.getAttribute("data-src") || "";
            coverUrl = fixUrl(coverUrl, cfg.baseUrl);
            if (coverUrl.includes("doubleclick") || coverUrl.includes("googlesyndication"))
              continue;
            items.push({ id, title: title.replace(/\s+/g, " ").trim(), coverUrl, url: `${cfg.baseUrl}/manga/${id}` });
          } catch {
          }
        }
        return items;
      }
      function hasNextPage(doc) {
        return !!doc.querySelector(selectors.nextPage);
      }
      function isValidGenre(genre) {
        if (!genre)
          return false;
        const lower = genre.toLowerCase();
        return !lower.includes("genre :") && !GENRE_BLOCKLIST.includes(lower);
      }
      return {
        normalizeTachiURL(rawId, title) {
          let cleanId = rawId;
          if (rawId.includes("://")) {
            try {
              cleanId = new URL(rawId).pathname.replace(/^\//, "").replace(/\/.*$/, "");
            } catch {
              cleanId = rawId.split("/").filter(Boolean).pop() || rawId;
            }
          }
          if (cleanId.startsWith("manga/"))
            cleanId = cleanId.replace("manga/", "");
          const looksLikeOldId = cleanId.match(/^(manga|read)-[a-z0-9]+$/i) || cleanId.match(/[a-z]{2,}\d{6,}/i);
          if (looksLikeOldId && title) {
            return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['']/g, "-").replace(/\.(\d)/g, "-$1").replace(/[^\w\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
          }
          return cleanId;
        },
        getTachiyomiSourceNames: () => cfg.tachiyomiNames.length ? cfg.tachiyomiNames : [cfg.name],
        getImageHeaders: () => ({ "Referer": cfg.baseUrl + "/", "Accept": "image/webp,image/apng,image/*,*/*;q=0.8" }),
        getFilters: () => [
          {
            id: "sort",
            label: "Order By",
            type: "select",
            default: "latest",
            options: [{ value: "newest", label: "Newest" }, { value: "latest", label: "Latest Updates" }, { value: "topread", label: "Top Read" }]
          },
          {
            id: "status",
            label: "Status",
            type: "select",
            default: "all",
            options: [{ value: "all", label: "All" }, { value: "completed", label: "Completed" }, { value: "ongoing", label: "Ongoing" }]
          },
          { id: "genre", label: "Genre", type: "select", default: "all", options: config.genres || DEFAULT_GENRES }
        ],
        async getPopularManga(page, filters = {}) {
          const code = FILTER_GRID[`${filters.sort || "topread"}-${filters.status || "all"}`] || 7;
          const url = `${cfg.baseUrl}/genre/${filters.genre || "all"}?filter=${code}&page=${page}`;
          const doc = parseHTMLDoc(await fetchPage(url));
          return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
        },
        async getLatestManga(page, filters = {}) {
          const code = FILTER_GRID[`${filters.sort || "latest"}-${filters.status || "all"}`] || 4;
          const url = `${cfg.baseUrl}/genre/${filters.genre || "all"}?filter=${code}&page=${page}`;
          const doc = parseHTMLDoc(await fetchPage(url));
          return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
        },
        async searchManga(query, page) {
          const url = `${cfg.baseUrl}/search/story/${query.replace(/\s+/g, "_")}?page=${page}`;
          try {
            const response = await browserFetch(url);
            if (!response.ok)
              return { manga: [], hasNextPage: false };
            const doc = parseHTMLDoc(await response.text());
            return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
          } catch {
            return { manga: [], hasNextPage: false };
          }
        },
        async getMangaDetails(mangaId) {
          const { url: initialUrl } = routeMangaUrl(mangaId);
          let url = initialUrl, html, doc;
          try {
            html = await fetchPage(url);
          } catch (e) {
            if (url.includes("chapmanganato.to")) {
              url = url.replace("chapmanganato.to", "natomanga.com");
              html = await fetchPage(url);
            } else
              throw e;
          }
          doc = parseHTMLDoc(html);
          let infoText = doc.querySelector(selectors.infoContainer);
          if (!infoText && url.includes("chapmanganato.to")) {
            url = url.replace("chapmanganato.to", "natomanga.com");
            try {
              doc = parseHTMLDoc(await fetchPage(url));
              infoText = doc.querySelector(selectors.infoContainer);
            } catch {
            }
          }
          if (!infoText)
            throw new Error(`Invalid page for ${url}`);
          const title = infoText.querySelector("h1")?.textContent?.trim() || mangaId;
          let coverImg = doc.querySelector(selectors.detailCover);
          let coverUrl = fixUrl(coverImg?.src || coverImg?.getAttribute("data-src") || "", new URL(url).origin);
          const infoItems = doc.querySelectorAll(".manga-info-text li, .variations-tableInfo tr, .story-info-right-extent p");
          let author = "", status = "unknown";
          const genres = [];
          for (const item of infoItems) {
            const text = item.textContent || "";
            if (text.toLowerCase().includes("author")) {
              author = Array.from(item.querySelectorAll("a")).map((a) => a.textContent?.trim()).filter(Boolean).join(", ") || text.replace(/Author\s*[:\-]?\s*/i, "").trim();
            }
            if (text.toLowerCase().includes("status")) {
              if (text.includes("ongoing"))
                status = "ongoing";
              else if (text.includes("completed"))
                status = "completed";
            }
          }
          let genreLinks = doc.querySelectorAll(".genres-wrap .genre-list a");
          if (!genreLinks.length) {
            for (const row of doc.querySelectorAll(".variations-tableInfo tr")) {
              if (row.textContent.includes("Genre")) {
                genreLinks = row.querySelectorAll("a");
                break;
              }
            }
          }
          for (const link of genreLinks) {
            const g = link.textContent?.trim();
            if (isValidGenre(g))
              genres.push(g);
          }
          let description = "";
          const descEl = doc.querySelector(selectors.detailDescription);
          if (descEl)
            description = descEl.textContent?.trim().replace(/^(Description|Summary)\s*[:\-]?\s*/i, "") || "";
          return { id: mangaId, title, coverUrl, author, description, status, genres, url };
        },
        async getMangaCover(mangaId) {
          let slug = mangaId.startsWith("http") ? mangaId.match(/\/manga\/([^\/\?]+)/)?.[1] || null : mangaId;
          if (!slug)
            return null;
          return `${cfg.coverServer}/${normalizeSlug(slug)}.webp`;
        },
        async getChapterList(mangaId) {
          const { url: initialUrl, cleanId } = routeMangaUrl(mangaId);
          if (cfg.hasChapterApi && !mangaId.startsWith("http") && !cleanId.match(/^manga-[a-z0-9]+$/i)) {
            try {
              const apiUrl = `${cfg.baseUrl}/api/manga/${cleanId}/chapters?limit=-1&offset=0`;
              const response = await serverFetch(apiUrl, { "Accept": "application/json", "Referer": cfg.baseUrl + "/" });
              if (response.ok) {
                const data = JSON.parse(await response.text());
                const chapters2 = data?.data?.chapters || data?.chapters;
                if (Array.isArray(chapters2)) {
                  return chapters2.map((ch) => ({
                    id: `${cleanId}/${ch.chapter_slug}`,
                    title: ch.chapter_name || `Chapter ${ch.chapter_num}`,
                    chapterNumber: ch.chapter_num,
                    url: `${cfg.baseUrl}/manga/${cleanId}/${ch.chapter_slug}`,
                    uploadDate: ch.updated_at ? Date.parse(ch.updated_at) : void 0
                  }));
                }
              }
            } catch {
            }
          }
          let url = initialUrl, html;
          try {
            html = await fetchPage(url);
          } catch (e) {
            if (url.includes("chapmanganato.to")) {
              url = url.replace("chapmanganato.to", "natomanga.com");
              html = await fetchPage(url);
            } else
              throw e;
          }
          const doc = parseHTMLDoc(html);
          const chapters = [];
          for (const link of doc.querySelectorAll(selectors.chapterLink)) {
            const href = link.href || link.getAttribute("href") || "";
            const text = link.textContent?.trim() || "";
            const match = href.match(/chapter[_-]?(\d+(?:[._-]\d+)?)/i) || text.match(/chapter\s*(\d+(?:\.\d+)?)/i);
            if (!match)
              continue;
            const chapterNumber = parseFloat(match[1].replace(/[_-]/g, "."));
            const parentRow = link.closest(".row, li, tr");
            const timeEl = parentRow?.querySelector(selectors.chapterDate);
            const uploadDate = timeEl ? Date.parse(timeEl.textContent || timeEl.getAttribute("title") || "") : void 0;
            chapters.push({
              id: `${mangaId}/chapter-${match[1]}`,
              title: text || `Chapter ${chapterNumber}`,
              chapterNumber,
              url: href.startsWith("http") ? href : cfg.baseUrl + href,
              uploadDate: isNaN(uploadDate) ? void 0 : uploadDate
            });
          }
          const seen = /* @__PURE__ */ new Set();
          return chapters.filter((ch) => {
            if (seen.has(ch.chapterNumber))
              return false;
            seen.add(ch.chapterNumber);
            return true;
          }).sort((a, b) => b.chapterNumber - a.chapterNumber);
        },
        async getChapterPages(chapterId) {
          const doc = parseHTMLDoc(await fetchPage(`${cfg.baseUrl}/manga/${chapterId}`));
          const container = doc.querySelector(selectors.readerContainer);
          if (!container) {
            console.warn(`[${cfg.name}] No reader container found`);
            return [];
          }
          const images = container.querySelectorAll("img");
          const candidates = [];
          for (const img of images) {
            let src = img.src || img.getAttribute("data-src") || img.getAttribute("data-original") || "";
            if (!src)
              continue;
            if (src.startsWith("//"))
              src = "https:" + src;
            if (!src.startsWith("http"))
              continue;
            candidates.push(src);
          }
          if (candidates.length === 0)
            return [];
          if (candidates.length === 1)
            return candidates;
          function getUrlPattern(url) {
            try {
              const u = new URL(url);
              const pathParts = u.pathname.split("/").filter(Boolean).slice(0, 2);
              return u.hostname + "/" + pathParts.join("/");
            } catch {
              return url;
            }
          }
          const patternCounts = {};
          for (const url of candidates) {
            const pattern = getUrlPattern(url);
            patternCounts[pattern] = (patternCounts[pattern] || 0) + 1;
          }
          let majorityPattern = "";
          let maxCount = 0;
          for (const [pattern, count] of Object.entries(patternCounts)) {
            if (count > maxCount) {
              maxCount = count;
              majorityPattern = pattern;
            }
          }
          const pages = [];
          for (const url of candidates) {
            const pattern = getUrlPattern(url);
            if (pattern === majorityPattern) {
              pages.push(url);
            } else {
              console.log(`[${cfg.name}] Filtered outlier: ${url.substring(0, 60)}...`);
            }
          }
          return pages;
        }
      };
    }
    module2.exports = { createMangaBoxSource: createMangaBoxSource2, DEFAULT_SELECTORS, DEFAULT_HEADERS, DEFAULT_GENRES, FILTER_GRID };
  }
});

// sources/mangabats/source.js
var { createMangaBoxSource } = require_MangaBoxBase();
module.exports = createMangaBoxSource({
  baseUrl: "https://www.mangabats.com",
  name: "Mangabats",
  id: "mangabats",
  tachiyomiNames: ["Mangabats", "MangaBats"],
  hasChapterApi: true,
  coverServer: "https://img-r1.2xstorage.com/thumb"
});
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZS5qcyIsICIuLi8uLi9saWIvdGhlbWVzL01hbmdhQm94L01hbmdhQm94QmFzZS5qcyIsICIuLi8uLi9zb3VyY2VzL21hbmdhYmF0cy9zb3VyY2UuanMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbIi8qKlxyXG4gKiBAZmlsZW92ZXJ2aWV3IENvcmUgdXRpbGl0aWVzIHNoYXJlZCBhY3Jvc3MgYWxsIGV4dGVuc2lvbnMuXHJcbiAqIFRoZXNlIGFyZSB0cnVseSBjb21tb24gaGVscGVycyAtIE5PVCB0aGUgbWFpbiBleHRlbnNpb24gbG9naWMuXHJcbiAqIEVhY2ggZXh0ZW5zaW9uIGltcGxlbWVudHMgaXRzIG93biBtZXRob2RzLCBpbXBvcnRpbmcgdXRpbGl0aWVzIGFzIG5lZWRlZC5cclxuICovXHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gVXRpbGl0eSBGdW5jdGlvbnMgKGNhbiBiZSBpbXBvcnRlZCBieSBleHRlbnNpb25zKVxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBEZWxheSBleGVjdXRpb24gZm9yIHNwZWNpZmllZCBtaWxsaXNlY29uZHMuXHJcbiAqIEBwYXJhbSB7bnVtYmVyfSBtcyAtIE1pbGxpc2Vjb25kcyB0byB3YWl0XHJcbiAqIEByZXR1cm5zIHtQcm9taXNlPHZvaWQ+fVxyXG4gKi9cclxuZnVuY3Rpb24gZGVsYXkobXMpIHtcclxuICAgIHJldHVybiBuZXcgUHJvbWlzZShyZXNvbHZlID0+IHNldFRpbWVvdXQocmVzb2x2ZSwgbXMpKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIE5vcm1hbGl6ZSBkaWFjcml0aWNzIGluIHNsdWdzIChcdTAwRTRcdTIxOTJhLCBcdTAwRjZcdTIxOTJvLCBcdTAwRkNcdTIxOTJ1LCBldGMuKVxyXG4gKiBGaXhlcyBicm9rZW4gc2x1Z3Mgd2hlcmUgc3BlY2lhbCBjaGFyYWN0ZXJzIGFyZSBzdHJpcHBlZCBpbnN0ZWFkIG9mIG5vcm1hbGl6ZWQuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSBzbHVnIC0gUmF3IHNsdWdcclxuICogQHJldHVybnMge3N0cmluZ30gLSBOb3JtYWxpemVkIHNsdWdcclxuICovXHJcbmZ1bmN0aW9uIG5vcm1hbGl6ZVNsdWcoc2x1Zykge1xyXG4gICAgcmV0dXJuIHNsdWcubm9ybWFsaXplKCdORkQnKVxyXG4gICAgICAgIC5yZXBsYWNlKC9bXFx1MDMwMC1cXHUwMzZmXS9nLCAnJykgLy8gUmVtb3ZlIGRpYWNyaXRpY2FsIG1hcmtzXHJcbiAgICAgICAgLnJlcGxhY2UoL1tcdTIwMTRcdTIwMTNdL2csICctJyk7IC8vIEhhbmRsZSBlbS1kYXNoL2VuLWRhc2hcclxufVxyXG5cclxuLyoqXHJcbiAqIFBhcnNlIEhUTUwgc3RyaW5nIGludG8gYSBET00gZG9jdW1lbnQuXHJcbiAqIFVzZXMgc2FuZGJveC1wcm92aWRlZCBwYXJzZUhUTUwgb3IgZmFsbHMgYmFjayB0byBET01QYXJzZXIuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSBodG1sIC0gSFRNTCBzdHJpbmcgdG8gcGFyc2VcclxuICogQHJldHVybnMge0RvY3VtZW50fVxyXG4gKi9cclxuZnVuY3Rpb24gcGFyc2VIVE1MRG9jKGh0bWwpIHtcclxuICAgIGNvbnN0IGdsb2JhbFBhcnNlSFRNTCA9IHR5cGVvZiBwYXJzZUhUTUwgIT09ICd1bmRlZmluZWQnID8gcGFyc2VIVE1MIDogbnVsbDtcclxuICAgIGlmIChnbG9iYWxQYXJzZUhUTUwpIHtcclxuICAgICAgICByZXR1cm4gZ2xvYmFsUGFyc2VIVE1MKGh0bWwpO1xyXG4gICAgfVxyXG4gICAgLy8gRmFsbGJhY2sgZm9yIG5vbi1zYW5kYm94ZWQgZW52aXJvbm1lbnRzIChkZXZlbG9wbWVudClcclxuICAgIGNvbnN0IHBhcnNlciA9IG5ldyBET01QYXJzZXIoKTtcclxuICAgIHJldHVybiBwYXJzZXIucGFyc2VGcm9tU3RyaW5nKGh0bWwsICd0ZXh0L2h0bWwnKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIEZpeCBwcm90b2NvbC1yZWxhdGl2ZSBvciByZWxhdGl2ZSBVUkxzLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gdXJsIC0gVVJMIHRvIGZpeFxyXG4gKiBAcGFyYW0ge3N0cmluZ30gYmFzZVVybCAtIEJhc2UgVVJMIGZvciByZWxhdGl2ZSBwYXRoc1xyXG4gKiBAcmV0dXJucyB7c3RyaW5nfVxyXG4gKi9cclxuZnVuY3Rpb24gZml4VXJsKHVybCwgYmFzZVVybCkge1xyXG4gICAgaWYgKCF1cmwpIHJldHVybiAnJztcclxuICAgIGlmICh1cmwuc3RhcnRzV2l0aCgnLy8nKSkgcmV0dXJuICdodHRwczonICsgdXJsO1xyXG4gICAgaWYgKHVybC5zdGFydHNXaXRoKCcvJykpIHJldHVybiBiYXNlVXJsICsgdXJsO1xyXG4gICAgcmV0dXJuIHVybDtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIEFkIEZpbHRlcmluZyBQYXR0ZXJuc1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBDb21tb24gYWQgbmV0d29yayBVUkwgcGF0dGVybnMgdG8gZmlsdGVyIG91dC5cclxuICovXHJcbmNvbnN0IEFEX1VSTF9QQVRURVJOUyA9IFtcclxuICAgICdkb3VibGVjbGljaycsXHJcbiAgICAnZ29vZ2xlc3luZGljYXRpb24nLFxyXG4gICAgJ2Fkc2VydmljZScsXHJcbiAgICAnYW1hem9uLWFkc3lzdGVtJyxcclxuICAgICdhZHMuJyxcclxuICAgICdiYW5uZXInLFxyXG4gICAgJ3NvdWxtYXRlJyxcclxuICAgICd3ZWJub3ZlbCcsXHJcbiAgICAnZGF0aW5nJyxcclxuICAgICdiZXR0aW5nJyxcclxuICAgICdjYXNpbm8nLFxyXG5dO1xyXG5cclxuLyoqXHJcbiAqIENoZWNrIGlmIFVSTCBpcyBsaWtlbHkgYW4gYWQuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSB1cmwgLSBVUkwgdG8gY2hlY2tcclxuICogQHJldHVybnMge2Jvb2xlYW59XHJcbiAqL1xyXG5mdW5jdGlvbiBpc0FkVXJsKHVybCkge1xyXG4gICAgY29uc3QgbG93ZXIgPSB1cmwudG9Mb3dlckNhc2UoKTtcclxuICAgIHJldHVybiBBRF9VUkxfUEFUVEVSTlMuc29tZShwYXR0ZXJuID0+IGxvd2VyLmluY2x1ZGVzKHBhdHRlcm4pKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIENvbW1vbiBhZC1yZWxhdGVkIEhUTUwgY29udGVudCBwYXR0ZXJucy5cclxuICovXHJcbmNvbnN0IEFEX0NPTlRFTlRfUEFUVEVSTlMgPSBbXHJcbiAgICAnYWR2ZXJ0aXNlbWVudCcsXHJcbiAgICAnc3BvbnNvcicsXHJcbiAgICAncHJvbW90ZWQnLFxyXG4gICAgJ3NvdWxtYXRlJyxcclxuICAgICdkYXRpbmcnLFxyXG5dO1xyXG5cclxuLyoqXHJcbiAqIENoZWNrIGlmIGVsZW1lbnQgaXMgbGlrZWx5IGFuIGFkIGJhc2VkIG9uIGNvbnRlbnQvY2xhc3MuXHJcbiAqIEBwYXJhbSB7RWxlbWVudH0gZWwgLSBFbGVtZW50IHRvIGNoZWNrXHJcbiAqIEByZXR1cm5zIHtib29sZWFufVxyXG4gKi9cclxuZnVuY3Rpb24gaXNBZEVsZW1lbnQoZWwpIHtcclxuICAgIGNvbnN0IGh0bWwgPSBlbC5pbm5lckhUTUw/LnRvTG93ZXJDYXNlKCkgfHwgJyc7XHJcbiAgICBjb25zdCBjbGFzc05hbWUgPSBlbC5jbGFzc05hbWU/LnRvTG93ZXJDYXNlKCkgfHwgJyc7XHJcblxyXG4gICAgaWYgKGNsYXNzTmFtZS5pbmNsdWRlcygnYWQnKSkgcmV0dXJuIHRydWU7XHJcbiAgICByZXR1cm4gQURfQ09OVEVOVF9QQVRURVJOUy5zb21lKHBhdHRlcm4gPT4gaHRtbC5pbmNsdWRlcyhwYXR0ZXJuKSk7XHJcbn1cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBSYXRlIExpbWl0aW5nXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIENyZWF0ZSBhIHJhdGUgbGltaXRlciBmb3IgYSBzb3VyY2UuXHJcbiAqIEBwYXJhbSB7bnVtYmVyfSBtaW5JbnRlcnZhbCAtIE1pbmltdW0gbWlsbGlzZWNvbmRzIGJldHdlZW4gcmVxdWVzdHNcclxuICogQHJldHVybnMge3t3YWl0OiAoKSA9PiBQcm9taXNlPHZvaWQ+fX1cclxuICovXHJcbmZ1bmN0aW9uIGNyZWF0ZVJhdGVMaW1pdGVyKG1pbkludGVydmFsID0gNjAwKSB7XHJcbiAgICBsZXQgbGFzdFJlcXVlc3RUaW1lID0gMDtcclxuXHJcbiAgICByZXR1cm4ge1xyXG4gICAgICAgIGFzeW5jIHdhaXQoKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XHJcbiAgICAgICAgICAgIGNvbnN0IHRpbWVTaW5jZUxhc3QgPSBub3cgLSBsYXN0UmVxdWVzdFRpbWU7XHJcbiAgICAgICAgICAgIGlmICh0aW1lU2luY2VMYXN0IDwgbWluSW50ZXJ2YWwpIHtcclxuICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KG1pbkludGVydmFsIC0gdGltZVNpbmNlTGFzdCk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgbGFzdFJlcXVlc3RUaW1lID0gRGF0ZS5ub3coKTtcclxuICAgICAgICB9XHJcbiAgICB9O1xyXG59XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gRXhwb3J0c1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbm1vZHVsZS5leHBvcnRzID0ge1xyXG4gICAgLy8gVXRpbGl0aWVzXHJcbiAgICBkZWxheSxcclxuICAgIG5vcm1hbGl6ZVNsdWcsXHJcbiAgICBwYXJzZUhUTUxEb2MsXHJcbiAgICBmaXhVcmwsXHJcblxyXG4gICAgLy8gQWQgZmlsdGVyaW5nXHJcbiAgICBBRF9VUkxfUEFUVEVSTlMsXHJcbiAgICBBRF9DT05URU5UX1BBVFRFUk5TLFxyXG4gICAgaXNBZFVybCxcclxuICAgIGlzQWRFbGVtZW50LFxyXG5cclxuICAgIC8vIFJhdGUgbGltaXRpbmdcclxuICAgIGNyZWF0ZVJhdGVMaW1pdGVyLFxyXG59O1xyXG4iLCAiLyoqXHJcbiAqIEBmaWxlb3ZlcnZpZXcgTWFuZ2FCb3ggVGhlbWUgRmFjdG9yeVxyXG4gKiBDcmVhdGVzIGEgY29tcGxldGUgc291cmNlIGltcGxlbWVudGF0aW9uIGZyb20gYSBzaW1wbGUgY29uZmlnLlxyXG4gKiBBbGwgTWFuZ2FCb3ggc2l0ZXMgdXNlIGlkZW50aWNhbCBlbmRwb2ludHMsIGp1c3QgZGlmZmVyZW50IGJhc2VVcmwuXHJcbiAqIFxyXG4gKiBVc2FnZTpcclxuICogICBjb25zdCBjb25maWcgPSB7IGJhc2VVcmw6ICdodHRwczovL3d3dy5tYW5nYWtha2Fsb3QuZ2cnLCBuYW1lOiAnTWFuZ2FrYWthbG90JywgLi4uIH07XHJcbiAqICAgbW9kdWxlLmV4cG9ydHMgPSBjcmVhdGVNYW5nYUJveFNvdXJjZShjb25maWcpO1xyXG4gKi9cclxuXHJcbmNvbnN0IHsgZGVsYXksIG5vcm1hbGl6ZVNsdWcsIHBhcnNlSFRNTERvYywgZml4VXJsLCBjcmVhdGVSYXRlTGltaXRlciB9ID0gcmVxdWlyZSgnLi4vLi4vY29yZS9CYXNlU291cmNlJyk7XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gRGVmYXVsdCBDb25maWd1cmF0aW9uXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuY29uc3QgREVGQVVMVF9DT05GSUcgPSB7XHJcbiAgICAvLyBSZXF1aXJlZCAtIG11c3QgYmUgb3ZlcnJpZGRlblxyXG4gICAgYmFzZVVybDogJycsXHJcbiAgICBuYW1lOiAnTWFuZ2FCb3gnLFxyXG4gICAgaWQ6ICdtYW5nYWJveCcsXHJcblxyXG4gICAgLy8gUmF0ZSBsaW1pdGluZ1xyXG4gICAgcmF0ZUxpbWl0OiA2MDAsXHJcblxyXG4gICAgLy8gSW1hZ2Ugc2VydmVyIChmb3IgZ2V0TWFuZ2FDb3ZlciBmYXN0IHBhdGgpXHJcbiAgICBjb3ZlclNlcnZlcjogJ2h0dHBzOi8vaW1nLXIxLjJ4c3RvcmFnZS5jb20vdGh1bWInLFxyXG5cclxuICAgIC8vIFRhY2hpeW9taSBzb3VyY2UgbmFtZXMgdGhpcyBleHRlbnNpb24gbWFwcyB0b1xyXG4gICAgdGFjaGl5b21pTmFtZXM6IFtdLFxyXG5cclxuICAgIC8vIEhhcyBKU09OIGNoYXB0ZXIgQVBJPyAob25seSBzb21lIHNpdGVzKVxyXG4gICAgaGFzQ2hhcHRlckFwaTogdHJ1ZSxcclxufTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBEZWZhdWx0IFNlbGVjdG9yc1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbmNvbnN0IERFRkFVTFRfU0VMRUNUT1JTID0ge1xyXG4gICAgbWFuZ2FJdGVtOiAnLmxpc3QtY29taWMtaXRlbS13cmFwLCAubGlzdC10cnV5ZW4taXRlbS13cmFwLCAuc3RvcnlfaXRlbSwgLmNvbnRlbnQtZ2VucmVzLWl0ZW0nLFxyXG4gICAgbWFuZ2FMaW5rOiAnLmxpc3Qtc3RvcnktaXRlbSwgYVtocmVmKj1cIi9tYW5nYS9cIl0nLFxyXG4gICAgbWFuZ2FUaXRsZTogJ2gzIGEnLFxyXG4gICAgbWFuZ2FDb3ZlcjogJ2ltZycsXHJcbiAgICBzbHVnUGF0dGVybjogL1xcL21hbmdhXFwvKFteXFwvXFw/XSspLyxcclxuICAgIG5leHRQYWdlOiAnLnBhZ2VfbGFzdCwgYS5wYWdlX2JsdWUucGFnZV9sYXN0LCBhLnBhZ2VfYmx1ZTpub3QoLnBhZ2VfbGFzdCknLFxyXG4gICAgaW5mb0NvbnRhaW5lcjogJy5tYW5nYS1pbmZvLXRleHQsIC5zdG9yeS1pbmZvLXJpZ2h0JyxcclxuICAgIGRldGFpbFRpdGxlOiAnaDEnLFxyXG4gICAgZGV0YWlsQ292ZXI6ICcubWFuZ2EtaW5mby1waWMgaW1nLCAuc3RvcnktaW5mby1sZWZ0IGltZywgLmluZm8taW1hZ2UgaW1nJyxcclxuICAgIGNoYXB0ZXJMaXN0OiAnLmNoYXB0ZXItbGlzdCwgLnJvdy1jb250ZW50LWNoYXB0ZXInLFxyXG4gICAgY2hhcHRlckxpbms6ICcuY2hhcHRlci1saXN0IGEsIC5yb3ctY29udGVudC1jaGFwdGVyIGEsIGEuY2hhcHRlci1uYW1lJyxcclxuICAgIGNoYXB0ZXJEYXRlOiAnLmNoYXB0ZXItdGltZSwgc3Bhblt0aXRsZV0sIC5jaGFwdGVyLXRpbWUtdGV4dCcsXHJcbiAgICByZWFkZXJDb250YWluZXI6ICcuY29udGFpbmVyLWNoYXB0ZXItcmVhZGVyLCAudnVuZy1kb2MsICN2dW5nZG9jJyxcclxuICAgIGRldGFpbERlc2NyaXB0aW9uOiAnI3BhbmVsLXN0b3J5LWluZm8tZGVzY3JpcHRpb24sICNub2lkdW5nbSwgLnBhbmVsLXN0b3J5LWluZm8tZGVzY3JpcHRpb24sIFtpdGVtcHJvcD1cImRlc2NyaXB0aW9uXCJdJyxcclxufTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBEZWZhdWx0IEhlYWRlcnNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5jb25zdCBERUZBVUxUX0hFQURFUlMgPSB7XHJcbiAgICAnVXNlci1BZ2VudCc6ICdNb3ppbGxhLzUuMCAoV2luZG93cyBOVCAxMC4wOyBXaW42NDsgeDY0KSBBcHBsZVdlYktpdC81MzcuMzYgKEtIVE1MLCBsaWtlIEdlY2tvKSBDaHJvbWUvMTIwLjAuMC4wIFNhZmFyaS81MzcuMzYnLFxyXG4gICAgJ0FjY2VwdCc6ICd0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLGFwcGxpY2F0aW9uL3htbDtxPTAuOSxpbWFnZS93ZWJwLGltYWdlL2FwbmcsKi8qO3E9MC44JyxcclxuICAgICdBY2NlcHQtTGFuZ3VhZ2UnOiAnZW4tVVMsZW47cT0wLjknLFxyXG4gICAgJ0FjY2VwdC1FbmNvZGluZyc6ICdnemlwLCBkZWZsYXRlLCBicicsXHJcbiAgICAnQ2FjaGUtQ29udHJvbCc6ICduby1jYWNoZScsXHJcbiAgICAnUHJhZ21hJzogJ25vLWNhY2hlJyxcclxuICAgICdTZWMtRmV0Y2gtRGVzdCc6ICdkb2N1bWVudCcsXHJcbiAgICAnU2VjLUZldGNoLU1vZGUnOiAnbmF2aWdhdGUnLFxyXG4gICAgJ1NlYy1GZXRjaC1TaXRlJzogJ3NhbWUtb3JpZ2luJyxcclxuICAgICdTZWMtRmV0Y2gtVXNlcic6ICc/MScsXHJcbiAgICAnU2VjLUNoLVVhJzogJ1wiTm90X0EgQnJhbmRcIjt2PVwiOFwiLCBcIkNocm9taXVtXCI7dj1cIjEyMFwiLCBcIkdvb2dsZSBDaHJvbWVcIjt2PVwiMTIwXCInLFxyXG4gICAgJ1NlYy1DaC1VYS1Nb2JpbGUnOiAnPzAnLFxyXG4gICAgJ1NlYy1DaC1VYS1QbGF0Zm9ybSc6ICdcIldpbmRvd3NcIicsXHJcbiAgICAnVXBncmFkZS1JbnNlY3VyZS1SZXF1ZXN0cyc6ICcxJyxcclxufTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBGaWx0ZXIgU3lzdGVtXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuY29uc3QgRklMVEVSX0dSSUQgPSB7XHJcbiAgICAnbmV3ZXN0LWFsbCc6IDEsICduZXdlc3QtY29tcGxldGVkJzogMiwgJ25ld2VzdC1vbmdvaW5nJzogMyxcclxuICAgICdsYXRlc3QtYWxsJzogNCwgJ2xhdGVzdC1jb21wbGV0ZWQnOiA1LCAnbGF0ZXN0LW9uZ29pbmcnOiA2LFxyXG4gICAgJ3RvcHJlYWQtYWxsJzogNywgJ3RvcHJlYWQtY29tcGxldGVkJzogOCwgJ3RvcHJlYWQtb25nb2luZyc6IDlcclxufTtcclxuXHJcbmNvbnN0IERFRkFVTFRfR0VOUkVTID0gW1xyXG4gICAgeyB2YWx1ZTogJ2FsbCcsIGxhYmVsOiAnQWxsIEdlbnJlcycgfSxcclxuICAgIHsgdmFsdWU6ICdhY3Rpb24nLCBsYWJlbDogJ0FjdGlvbicgfSxcclxuICAgIHsgdmFsdWU6ICdhZHZlbnR1cmUnLCBsYWJlbDogJ0FkdmVudHVyZScgfSxcclxuICAgIHsgdmFsdWU6ICdjb21lZHknLCBsYWJlbDogJ0NvbWVkeScgfSxcclxuICAgIHsgdmFsdWU6ICdkcmFtYScsIGxhYmVsOiAnRHJhbWEnIH0sXHJcbiAgICB7IHZhbHVlOiAnZmFudGFzeScsIGxhYmVsOiAnRmFudGFzeScgfSxcclxuICAgIHsgdmFsdWU6ICdoYXJlbScsIGxhYmVsOiAnSGFyZW0nIH0sXHJcbiAgICB7IHZhbHVlOiAnaGlzdG9yaWNhbCcsIGxhYmVsOiAnSGlzdG9yaWNhbCcgfSxcclxuICAgIHsgdmFsdWU6ICdob3Jyb3InLCBsYWJlbDogJ0hvcnJvcicgfSxcclxuICAgIHsgdmFsdWU6ICdpc2VrYWknLCBsYWJlbDogJ0lzZWthaScgfSxcclxuICAgIHsgdmFsdWU6ICdqb3NlaScsIGxhYmVsOiAnSm9zZWknIH0sXHJcbiAgICB7IHZhbHVlOiAnbWFydGlhbC1hcnRzJywgbGFiZWw6ICdNYXJ0aWFsIEFydHMnIH0sXHJcbiAgICB7IHZhbHVlOiAnbWF0dXJlJywgbGFiZWw6ICdNYXR1cmUnIH0sXHJcbiAgICB7IHZhbHVlOiAnbXlzdGVyeScsIGxhYmVsOiAnTXlzdGVyeScgfSxcclxuICAgIHsgdmFsdWU6ICdwc3ljaG9sb2dpY2FsJywgbGFiZWw6ICdQc3ljaG9sb2dpY2FsJyB9LFxyXG4gICAgeyB2YWx1ZTogJ3JvbWFuY2UnLCBsYWJlbDogJ1JvbWFuY2UnIH0sXHJcbiAgICB7IHZhbHVlOiAnc2Nob29sLWxpZmUnLCBsYWJlbDogJ1NjaG9vbCBMaWZlJyB9LFxyXG4gICAgeyB2YWx1ZTogJ3NjaS1maScsIGxhYmVsOiAnU2NpLUZpJyB9LFxyXG4gICAgeyB2YWx1ZTogJ3NlaW5lbicsIGxhYmVsOiAnU2VpbmVuJyB9LFxyXG4gICAgeyB2YWx1ZTogJ3Nob3VqbycsIGxhYmVsOiAnU2hvdWpvJyB9LFxyXG4gICAgeyB2YWx1ZTogJ3Nob3VuZW4nLCBsYWJlbDogJ1Nob3VuZW4nIH0sXHJcbiAgICB7IHZhbHVlOiAnc2xpY2Utb2YtbGlmZScsIGxhYmVsOiAnU2xpY2Ugb2YgTGlmZScgfSxcclxuICAgIHsgdmFsdWU6ICdzcG9ydHMnLCBsYWJlbDogJ1Nwb3J0cycgfSxcclxuICAgIHsgdmFsdWU6ICdzdXBlcm5hdHVyYWwnLCBsYWJlbDogJ1N1cGVybmF0dXJhbCcgfSxcclxuICAgIHsgdmFsdWU6ICd0cmFnZWR5JywgbGFiZWw6ICdUcmFnZWR5JyB9LFxyXG4gICAgeyB2YWx1ZTogJ3dlYnRvb25zJywgbGFiZWw6ICdXZWJ0b29ucycgfSxcclxuXTtcclxuXHJcbmNvbnN0IEdFTlJFX0JMT0NLTElTVCA9IFtcclxuICAgICdsb2dpbicsICdyZWdpc3RlcicsICdsb2cgaW4nLCAnc2lnbiB1cCcsICdyYXRlJywgJ3ZvdGUnLCAndXB2b3RlJywgJ2Rvd252b3RlJyxcclxuICAgICdob21lJywgJ21hbmdhIGxpc3QnLCAnbmV3IHJlbGVhc2UnLCAnbGF0ZXN0IHVwZGF0ZXMnLCAnaG90IG1hbmdhJyxcclxuICAgICdiZXN0JywgJ25ld2VzdCcsICdvbGRlc3QnLCAnd2Vla2x5JywgJ21vbnRobHknLCAnYWxsJyxcclxuICAgICdzdXJwcmlzZWQnLCAnYW5ncnknLCAnc2FkJywgJ2Z1bm55JywgJ2xvdmUnLFxyXG4gICAgJ29wZW4gdG9yYWthLmNvbScsICdsZWFybiBtb3JlJyxcclxuXTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBGYWN0b3J5IEZ1bmN0aW9uXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIENyZWF0ZSBhIGNvbXBsZXRlIE1hbmdhQm94IHNvdXJjZSBmcm9tIGNvbmZpZy5cclxuICogQHBhcmFtIHtPYmplY3R9IGNvbmZpZyAtIFNvdXJjZSBjb25maWd1cmF0aW9uXHJcbiAqIEByZXR1cm5zIHtPYmplY3R9IC0gQ29tcGxldGUgc291cmNlIGltcGxlbWVudGF0aW9uXHJcbiAqL1xyXG5mdW5jdGlvbiBjcmVhdGVNYW5nYUJveFNvdXJjZShjb25maWcpIHtcclxuICAgIGNvbnN0IGNmZyA9IHsgLi4uREVGQVVMVF9DT05GSUcsIC4uLmNvbmZpZyB9O1xyXG4gICAgY29uc3Qgc2VsZWN0b3JzID0geyAuLi5ERUZBVUxUX1NFTEVDVE9SUywgLi4uY29uZmlnLnNlbGVjdG9ycyB9O1xyXG4gICAgY29uc3QgcmF0ZUxpbWl0ZXIgPSBjcmVhdGVSYXRlTGltaXRlcihjZmcucmF0ZUxpbWl0KTtcclxuXHJcbiAgICAvLyA9PT09PT09PT09IEhUVFAgQ2xpZW50IHdpdGggQ2xvdWRmbGFyZSBIYW5kbGluZyA9PT09PT09PT09XHJcbiAgICBhc3luYyBmdW5jdGlvbiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzID0gMikge1xyXG4gICAgICAgIGF3YWl0IHJhdGVMaW1pdGVyLndhaXQoKTtcclxuXHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgLy8gVXNlIGJyb3dzZXJGZXRjaCBmb3Igc2l0ZXMgd2l0aCBDbG91ZGZsYXJlIHByb3RlY3Rpb25cclxuICAgICAgICAgICAgLy8gVGhpcyBzaGFyZXMgdGhlIHNlc3Npb24gY29va2llcyB3aXRoIHRoZSBtYWluIGJyb3dzZXIgd2luZG93XHJcbiAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgYnJvd3NlckZldGNoKHVybCk7XHJcblxyXG4gICAgICAgICAgICBpZiAocmVzcG9uc2Uuc3RhdHVzID09PSA0MjkpIHtcclxuICAgICAgICAgICAgICAgIGlmIChyZXRyaWVzID4gMCkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnNvbGUud2FybihgWyR7Y2ZnLm5hbWV9XSBSYXRlIGxpbWl0ZWQsIHdhaXRpbmcuLi5gKTtcclxuICAgICAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSgyMDAwICsgTWF0aC5yYW5kb20oKSAqIDEwMDApO1xyXG4gICAgICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0hUVFAgNDI5OiBSYXRlIExpbWl0IEV4Y2VlZGVkJyk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGlmICghcmVzcG9uc2Uub2spIHtcclxuICAgICAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c30gZmV0Y2hpbmcgJHt1cmx9YCk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIHJldHVybiByZXNwb25zZS50ZXh0KCk7XHJcbiAgICAgICAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgICAgICAgICAgaWYgKGVycm9yLmNhdXNlPy5jb2RlID09PSAnRUNPTk5SRVNFVCcgJiYgcmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDEwMDApO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgLSAxKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB0aHJvdyBlcnJvcjtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgLy8gPT09PT09PT09PSBTbWFydCBJRCBSb3V0aW5nIChmb3IgTWFuZ2FuYXRvIGNvbXBhdCkgPT09PT09PT09PVxyXG4gICAgZnVuY3Rpb24gcm91dGVNYW5nYVVybChtYW5nYUlkKSB7XHJcbiAgICAgICAgbGV0IGNsZWFuSWQgPSBtYW5nYUlkO1xyXG4gICAgICAgIGlmICghbWFuZ2FJZC5zdGFydHNXaXRoKCdodHRwJykpIHtcclxuICAgICAgICAgICAgaWYgKGNsZWFuSWQuc3RhcnRzV2l0aCgnLycpKSBjbGVhbklkID0gY2xlYW5JZC5zdWJzdHJpbmcoMSk7XHJcbiAgICAgICAgICAgIGlmIChjbGVhbklkLnN0YXJ0c1dpdGgoJ21hbmdhLycpKSBjbGVhbklkID0gY2xlYW5JZC5yZXBsYWNlKCdtYW5nYS8nLCAnJyk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBpZiAobWFuZ2FJZC5zdGFydHNXaXRoKCdodHRwJykpIHtcclxuICAgICAgICAgICAgbGV0IHVybCA9IG1hbmdhSWQ7XHJcbiAgICAgICAgICAgIGlmICh1cmwuaW5jbHVkZXMoJ3JlYWRtYW5nYW5hdG8uY29tJykgfHwgdXJsLmluY2x1ZGVzKCdtYW5nYW5lbG8uY29tJykgfHwgdXJsLmluY2x1ZGVzKCdtYW5nYW5hdG8uY29tJykpIHtcclxuICAgICAgICAgICAgICAgIHVybCA9IHVybC5yZXBsYWNlKC9odHRwcz86XFwvXFwvKHJlYWRtYW5nYW5hdG9cXC5jb218bWFuZ2FuZWxvXFwuY29tfG1hbmdhbmF0b1xcLmNvbSkvLCAnaHR0cHM6Ly9jaGFwbWFuZ2FuYXRvLnRvJyk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgcmV0dXJuIHsgdXJsLCBjbGVhbklkLCBpc01hbmdhbmF0bzogZmFsc2UgfTtcclxuICAgICAgICB9IGVsc2UgaWYgKGNsZWFuSWQubWF0Y2goL15tYW5nYS1bYS16MC05XSskL2kpKSB7XHJcbiAgICAgICAgICAgIHJldHVybiB7IHVybDogYGh0dHBzOi8vY2hhcG1hbmdhbmF0by50by8ke2NsZWFuSWR9YCwgY2xlYW5JZCwgaXNNYW5nYW5hdG86IHRydWUgfTtcclxuICAgICAgICB9XHJcbiAgICAgICAgcmV0dXJuIHsgdXJsOiBgJHtjZmcuYmFzZVVybH0vbWFuZ2EvJHtjbGVhbklkfWAsIGNsZWFuSWQsIGlzTWFuZ2FuYXRvOiBmYWxzZSB9O1xyXG4gICAgfVxyXG5cclxuICAgIC8vID09PT09PT09PT0gUGFyc2luZyBIZWxwZXJzID09PT09PT09PT1cclxuICAgIGZ1bmN0aW9uIHBhcnNlTWFuZ2FMaXN0KGRvYykge1xyXG4gICAgICAgIGNvbnN0IGl0ZW1zID0gW107XHJcbiAgICAgICAgY29uc3QgbWFuZ2FJdGVtcyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9ycy5tYW5nYUl0ZW0pO1xyXG5cclxuICAgICAgICBmb3IgKGNvbnN0IGl0ZW0gb2YgbWFuZ2FJdGVtcykge1xyXG4gICAgICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgaXRlbUh0bWwgPSBpdGVtLmlubmVySFRNTD8udG9Mb3dlckNhc2UoKSB8fCAnJztcclxuICAgICAgICAgICAgICAgIGlmIChpdGVtSHRtbC5pbmNsdWRlcygnYWR2ZXJ0aXNlbWVudCcpIHx8IGl0ZW1IdG1sLmluY2x1ZGVzKCdzcG9uc29yJykgfHwgaXRlbUh0bWwuaW5jbHVkZXMoJ3NvdWxtYXRlJykpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgICAgIGNvbnN0IGxpbmtFbCA9IGl0ZW0ucXVlcnlTZWxlY3RvcignLmxpc3Qtc3RvcnktaXRlbScpIHx8IGl0ZW0ucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMubWFuZ2FMaW5rKSB8fCBpdGVtLnF1ZXJ5U2VsZWN0b3IoJ2EnKTtcclxuICAgICAgICAgICAgICAgIGlmICghbGlua0VsKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgICAgICBjb25zdCB1cmwgPSBsaW5rRWwuaHJlZiB8fCBsaW5rRWwuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBtYXRjaCA9IHVybC5tYXRjaChzZWxlY3RvcnMuc2x1Z1BhdHRlcm4pO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFtYXRjaCkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICAgICAgY29uc3QgaWQgPSBtYXRjaFsxXTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHRpdGxlRWwgPSBpdGVtLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLm1hbmdhVGl0bGUpO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgaW1nRWwgPSBpdGVtLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLm1hbmdhQ292ZXIpO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgdGl0bGUgPSB0aXRsZUVsPy50ZXh0Q29udGVudD8udHJpbSgpIHx8IGxpbmtFbC5nZXRBdHRyaWJ1dGUoJ3RpdGxlJykgfHwgaW1nRWw/LmFsdCB8fCAnJztcclxuICAgICAgICAgICAgICAgIGlmICghdGl0bGUgfHwgdGl0bGUubGVuZ3RoIDwgMikgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gaW1nRWw/LnNyYyB8fCBpbWdFbD8uZ2V0QXR0cmlidXRlKCdkYXRhLXNyYycpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgY292ZXJVcmwgPSBmaXhVcmwoY292ZXJVcmwsIGNmZy5iYXNlVXJsKTtcclxuXHJcbiAgICAgICAgICAgICAgICBpZiAoY292ZXJVcmwuaW5jbHVkZXMoJ2RvdWJsZWNsaWNrJykgfHwgY292ZXJVcmwuaW5jbHVkZXMoJ2dvb2dsZXN5bmRpY2F0aW9uJykpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgICAgIGl0ZW1zLnB1c2goeyBpZCwgdGl0bGU6IHRpdGxlLnJlcGxhY2UoL1xccysvZywgJyAnKS50cmltKCksIGNvdmVyVXJsLCB1cmw6IGAke2NmZy5iYXNlVXJsfS9tYW5nYS8ke2lkfWAgfSk7XHJcbiAgICAgICAgICAgIH0gY2F0Y2ggeyB9XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHJldHVybiBpdGVtcztcclxuICAgIH1cclxuXHJcbiAgICBmdW5jdGlvbiBoYXNOZXh0UGFnZShkb2MpIHtcclxuICAgICAgICByZXR1cm4gISFkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMubmV4dFBhZ2UpO1xyXG4gICAgfVxyXG5cclxuICAgIGZ1bmN0aW9uIGlzVmFsaWRHZW5yZShnZW5yZSkge1xyXG4gICAgICAgIGlmICghZ2VucmUpIHJldHVybiBmYWxzZTtcclxuICAgICAgICBjb25zdCBsb3dlciA9IGdlbnJlLnRvTG93ZXJDYXNlKCk7XHJcbiAgICAgICAgcmV0dXJuICFsb3dlci5pbmNsdWRlcygnZ2VucmUgOicpICYmICFHRU5SRV9CTE9DS0xJU1QuaW5jbHVkZXMobG93ZXIpO1xyXG4gICAgfVxyXG5cclxuICAgIC8vID09PT09PT09PT0gUmV0dXJuIFNvdXJjZSBJbXBsZW1lbnRhdGlvbiA9PT09PT09PT09XHJcbiAgICByZXR1cm4ge1xyXG4gICAgICAgIG5vcm1hbGl6ZVRhY2hpVVJMKHJhd0lkLCB0aXRsZSkge1xyXG4gICAgICAgICAgICBsZXQgY2xlYW5JZCA9IHJhd0lkO1xyXG4gICAgICAgICAgICBpZiAocmF3SWQuaW5jbHVkZXMoJzovLycpKSB7XHJcbiAgICAgICAgICAgICAgICB0cnkgeyBjbGVhbklkID0gbmV3IFVSTChyYXdJZCkucGF0aG5hbWUucmVwbGFjZSgvXlxcLy8sICcnKS5yZXBsYWNlKC9cXC8uKiQvLCAnJyk7IH1cclxuICAgICAgICAgICAgICAgIGNhdGNoIHsgY2xlYW5JZCA9IHJhd0lkLnNwbGl0KCcvJykuZmlsdGVyKEJvb2xlYW4pLnBvcCgpIHx8IHJhd0lkOyB9XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgaWYgKGNsZWFuSWQuc3RhcnRzV2l0aCgnbWFuZ2EvJykpIGNsZWFuSWQgPSBjbGVhbklkLnJlcGxhY2UoJ21hbmdhLycsICcnKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGxvb2tzTGlrZU9sZElkID0gY2xlYW5JZC5tYXRjaCgvXihtYW5nYXxyZWFkKS1bYS16MC05XSskL2kpIHx8IGNsZWFuSWQubWF0Y2goL1thLXpdezIsfVxcZHs2LH0vaSk7XHJcbiAgICAgICAgICAgIGlmIChsb29rc0xpa2VPbGRJZCAmJiB0aXRsZSkge1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIHRpdGxlLm5vcm1hbGl6ZSgnTkZEJykucmVwbGFjZSgvW1xcdTAzMDAtXFx1MDM2Zl0vZywgJycpLnRvTG93ZXJDYXNlKClcclxuICAgICAgICAgICAgICAgICAgICAucmVwbGFjZSgvWycnXS9nLCAnLScpLnJlcGxhY2UoL1xcLihcXGQpL2csICctJDEnKS5yZXBsYWNlKC9bXlxcd1xccy1dL2csICcnKVxyXG4gICAgICAgICAgICAgICAgICAgIC5yZXBsYWNlKC9cXHMrL2csICctJykucmVwbGFjZSgvLSsvZywgJy0nKS5yZXBsYWNlKC9eLXwtJC9nLCAnJyk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgcmV0dXJuIGNsZWFuSWQ7XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgZ2V0VGFjaGl5b21pU291cmNlTmFtZXM6ICgpID0+IGNmZy50YWNoaXlvbWlOYW1lcy5sZW5ndGggPyBjZmcudGFjaGl5b21pTmFtZXMgOiBbY2ZnLm5hbWVdLFxyXG5cclxuICAgICAgICBnZXRJbWFnZUhlYWRlcnM6ICgpID0+ICh7ICdSZWZlcmVyJzogY2ZnLmJhc2VVcmwgKyAnLycsICdBY2NlcHQnOiAnaW1hZ2Uvd2VicCxpbWFnZS9hcG5nLGltYWdlLyosKi8qO3E9MC44JyB9KSxcclxuXHJcbiAgICAgICAgZ2V0RmlsdGVyczogKCkgPT4gW1xyXG4gICAgICAgICAgICB7XHJcbiAgICAgICAgICAgICAgICBpZDogJ3NvcnQnLCBsYWJlbDogJ09yZGVyIEJ5JywgdHlwZTogJ3NlbGVjdCcsIGRlZmF1bHQ6ICdsYXRlc3QnLFxyXG4gICAgICAgICAgICAgICAgb3B0aW9uczogW3sgdmFsdWU6ICduZXdlc3QnLCBsYWJlbDogJ05ld2VzdCcgfSwgeyB2YWx1ZTogJ2xhdGVzdCcsIGxhYmVsOiAnTGF0ZXN0IFVwZGF0ZXMnIH0sIHsgdmFsdWU6ICd0b3ByZWFkJywgbGFiZWw6ICdUb3AgUmVhZCcgfV1cclxuICAgICAgICAgICAgfSxcclxuICAgICAgICAgICAge1xyXG4gICAgICAgICAgICAgICAgaWQ6ICdzdGF0dXMnLCBsYWJlbDogJ1N0YXR1cycsIHR5cGU6ICdzZWxlY3QnLCBkZWZhdWx0OiAnYWxsJyxcclxuICAgICAgICAgICAgICAgIG9wdGlvbnM6IFt7IHZhbHVlOiAnYWxsJywgbGFiZWw6ICdBbGwnIH0sIHsgdmFsdWU6ICdjb21wbGV0ZWQnLCBsYWJlbDogJ0NvbXBsZXRlZCcgfSwgeyB2YWx1ZTogJ29uZ29pbmcnLCBsYWJlbDogJ09uZ29pbmcnIH1dXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgICAgIHsgaWQ6ICdnZW5yZScsIGxhYmVsOiAnR2VucmUnLCB0eXBlOiAnc2VsZWN0JywgZGVmYXVsdDogJ2FsbCcsIG9wdGlvbnM6IGNvbmZpZy5nZW5yZXMgfHwgREVGQVVMVF9HRU5SRVMgfSxcclxuICAgICAgICBdLFxyXG5cclxuICAgICAgICBhc3luYyBnZXRQb3B1bGFyTWFuZ2EocGFnZSwgZmlsdGVycyA9IHt9KSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGNvZGUgPSBGSUxURVJfR1JJRFtgJHtmaWx0ZXJzLnNvcnQgfHwgJ3RvcHJlYWQnfS0ke2ZpbHRlcnMuc3RhdHVzIHx8ICdhbGwnfWBdIHx8IDc7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS9nZW5yZS8ke2ZpbHRlcnMuZ2VucmUgfHwgJ2FsbCd9P2ZpbHRlcj0ke2NvZGV9JnBhZ2U9JHtwYWdlfWA7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhhd2FpdCBmZXRjaFBhZ2UodXJsKSk7XHJcbiAgICAgICAgICAgIHJldHVybiB7IG1hbmdhOiBwYXJzZU1hbmdhTGlzdChkb2MpLCBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jKSB9O1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIGdldExhdGVzdE1hbmdhKHBhZ2UsIGZpbHRlcnMgPSB7fSkge1xyXG4gICAgICAgICAgICBjb25zdCBjb2RlID0gRklMVEVSX0dSSURbYCR7ZmlsdGVycy5zb3J0IHx8ICdsYXRlc3QnfS0ke2ZpbHRlcnMuc3RhdHVzIHx8ICdhbGwnfWBdIHx8IDQ7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS9nZW5yZS8ke2ZpbHRlcnMuZ2VucmUgfHwgJ2FsbCd9P2ZpbHRlcj0ke2NvZGV9JnBhZ2U9JHtwYWdlfWA7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhhd2FpdCBmZXRjaFBhZ2UodXJsKSk7XHJcbiAgICAgICAgICAgIHJldHVybiB7IG1hbmdhOiBwYXJzZU1hbmdhTGlzdChkb2MpLCBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jKSB9O1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIHNlYXJjaE1hbmdhKHF1ZXJ5LCBwYWdlKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS9zZWFyY2gvc3RvcnkvJHtxdWVyeS5yZXBsYWNlKC9cXHMrL2csICdfJyl9P3BhZ2U9JHtwYWdlfWA7XHJcbiAgICAgICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGJyb3dzZXJGZXRjaCh1cmwpO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFyZXNwb25zZS5vaykgcmV0dXJuIHsgbWFuZ2E6IFtdLCBoYXNOZXh0UGFnZTogZmFsc2UgfTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhhd2FpdCByZXNwb25zZS50ZXh0KCkpO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIHsgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYyksIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MpIH07XHJcbiAgICAgICAgICAgIH0gY2F0Y2ggeyByZXR1cm4geyBtYW5nYTogW10sIGhhc05leHRQYWdlOiBmYWxzZSB9OyB9XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0TWFuZ2FEZXRhaWxzKG1hbmdhSWQpIHtcclxuICAgICAgICAgICAgY29uc3QgeyB1cmw6IGluaXRpYWxVcmwgfSA9IHJvdXRlTWFuZ2FVcmwobWFuZ2FJZCk7XHJcbiAgICAgICAgICAgIGxldCB1cmwgPSBpbml0aWFsVXJsLCBodG1sLCBkb2M7XHJcblxyXG4gICAgICAgICAgICB0cnkgeyBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7IH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgICAgIGlmICh1cmwuaW5jbHVkZXMoJ2NoYXBtYW5nYW5hdG8udG8nKSkge1xyXG4gICAgICAgICAgICAgICAgICAgIHVybCA9IHVybC5yZXBsYWNlKCdjaGFwbWFuZ2FuYXRvLnRvJywgJ25hdG9tYW5nYS5jb20nKTtcclxuICAgICAgICAgICAgICAgICAgICBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgICAgICAgICB9IGVsc2UgdGhyb3cgZTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG4gICAgICAgICAgICBsZXQgaW5mb1RleHQgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuaW5mb0NvbnRhaW5lcik7XHJcblxyXG4gICAgICAgICAgICBpZiAoIWluZm9UZXh0ICYmIHVybC5pbmNsdWRlcygnY2hhcG1hbmdhbmF0by50bycpKSB7XHJcbiAgICAgICAgICAgICAgICB1cmwgPSB1cmwucmVwbGFjZSgnY2hhcG1hbmdhbmF0by50bycsICduYXRvbWFuZ2EuY29tJyk7XHJcbiAgICAgICAgICAgICAgICB0cnkgeyBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKHVybCkpOyBpbmZvVGV4dCA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5pbmZvQ29udGFpbmVyKTsgfSBjYXRjaCB7IH1cclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICBpZiAoIWluZm9UZXh0KSB0aHJvdyBuZXcgRXJyb3IoYEludmFsaWQgcGFnZSBmb3IgJHt1cmx9YCk7XHJcblxyXG4gICAgICAgICAgICBjb25zdCB0aXRsZSA9IGluZm9UZXh0LnF1ZXJ5U2VsZWN0b3IoJ2gxJyk/LnRleHRDb250ZW50Py50cmltKCkgfHwgbWFuZ2FJZDtcclxuICAgICAgICAgICAgbGV0IGNvdmVySW1nID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmRldGFpbENvdmVyKTtcclxuICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gZml4VXJsKGNvdmVySW1nPy5zcmMgfHwgY292ZXJJbWc/LmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCAnJywgbmV3IFVSTCh1cmwpLm9yaWdpbik7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBpbmZvSXRlbXMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnLm1hbmdhLWluZm8tdGV4dCBsaSwgLnZhcmlhdGlvbnMtdGFibGVJbmZvIHRyLCAuc3RvcnktaW5mby1yaWdodC1leHRlbnQgcCcpO1xyXG4gICAgICAgICAgICBsZXQgYXV0aG9yID0gJycsIHN0YXR1cyA9ICd1bmtub3duJztcclxuICAgICAgICAgICAgY29uc3QgZ2VucmVzID0gW107XHJcblxyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGl0ZW0gb2YgaW5mb0l0ZW1zKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCB0ZXh0ID0gaXRlbS50ZXh0Q29udGVudCB8fCAnJztcclxuICAgICAgICAgICAgICAgIGlmICh0ZXh0LnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoJ2F1dGhvcicpKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgYXV0aG9yID0gQXJyYXkuZnJvbShpdGVtLnF1ZXJ5U2VsZWN0b3JBbGwoJ2EnKSkubWFwKGEgPT4gYS50ZXh0Q29udGVudD8udHJpbSgpKS5maWx0ZXIoQm9vbGVhbikuam9pbignLCAnKVxyXG4gICAgICAgICAgICAgICAgICAgICAgICB8fCB0ZXh0LnJlcGxhY2UoL0F1dGhvclxccypbOlxcLV0/XFxzKi9pLCAnJykudHJpbSgpO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgaWYgKHRleHQudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnc3RhdHVzJykpIHtcclxuICAgICAgICAgICAgICAgICAgICBpZiAodGV4dC5pbmNsdWRlcygnb25nb2luZycpKSBzdGF0dXMgPSAnb25nb2luZyc7XHJcbiAgICAgICAgICAgICAgICAgICAgZWxzZSBpZiAodGV4dC5pbmNsdWRlcygnY29tcGxldGVkJykpIHN0YXR1cyA9ICdjb21wbGV0ZWQnO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBsZXQgZ2VucmVMaW5rcyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKCcuZ2VucmVzLXdyYXAgLmdlbnJlLWxpc3QgYScpO1xyXG4gICAgICAgICAgICBpZiAoIWdlbnJlTGlua3MubGVuZ3RoKSB7XHJcbiAgICAgICAgICAgICAgICBmb3IgKGNvbnN0IHJvdyBvZiBkb2MucXVlcnlTZWxlY3RvckFsbCgnLnZhcmlhdGlvbnMtdGFibGVJbmZvIHRyJykpIHtcclxuICAgICAgICAgICAgICAgICAgICBpZiAocm93LnRleHRDb250ZW50LmluY2x1ZGVzKCdHZW5yZScpKSB7IGdlbnJlTGlua3MgPSByb3cucXVlcnlTZWxlY3RvckFsbCgnYScpOyBicmVhazsgfVxyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGZvciAoY29uc3QgbGluayBvZiBnZW5yZUxpbmtzKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBnID0gbGluay50ZXh0Q29udGVudD8udHJpbSgpO1xyXG4gICAgICAgICAgICAgICAgaWYgKGlzVmFsaWRHZW5yZShnKSkgZ2VucmVzLnB1c2goZyk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGxldCBkZXNjcmlwdGlvbiA9ICcnO1xyXG4gICAgICAgICAgICBjb25zdCBkZXNjRWwgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuZGV0YWlsRGVzY3JpcHRpb24pO1xyXG4gICAgICAgICAgICBpZiAoZGVzY0VsKSBkZXNjcmlwdGlvbiA9IGRlc2NFbC50ZXh0Q29udGVudD8udHJpbSgpLnJlcGxhY2UoL14oRGVzY3JpcHRpb258U3VtbWFyeSlcXHMqWzpcXC1dP1xccyovaSwgJycpIHx8ICcnO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHsgaWQ6IG1hbmdhSWQsIHRpdGxlLCBjb3ZlclVybCwgYXV0aG9yLCBkZXNjcmlwdGlvbiwgc3RhdHVzLCBnZW5yZXMsIHVybCB9O1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIGdldE1hbmdhQ292ZXIobWFuZ2FJZCkge1xyXG4gICAgICAgICAgICBsZXQgc2x1ZyA9IG1hbmdhSWQuc3RhcnRzV2l0aCgnaHR0cCcpID8gKG1hbmdhSWQubWF0Y2goL1xcL21hbmdhXFwvKFteXFwvXFw/XSspLyk/LlsxXSB8fCBudWxsKSA6IG1hbmdhSWQ7XHJcbiAgICAgICAgICAgIGlmICghc2x1ZykgcmV0dXJuIG51bGw7XHJcbiAgICAgICAgICAgIHJldHVybiBgJHtjZmcuY292ZXJTZXJ2ZXJ9LyR7bm9ybWFsaXplU2x1ZyhzbHVnKX0ud2VicGA7XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0Q2hhcHRlckxpc3QobWFuZ2FJZCkge1xyXG4gICAgICAgICAgICBjb25zdCB7IHVybDogaW5pdGlhbFVybCwgY2xlYW5JZCB9ID0gcm91dGVNYW5nYVVybChtYW5nYUlkKTtcclxuXHJcbiAgICAgICAgICAgIC8vIFRyeSBKU09OIEFQSSBmaXJzdFxyXG4gICAgICAgICAgICBpZiAoY2ZnLmhhc0NoYXB0ZXJBcGkgJiYgIW1hbmdhSWQuc3RhcnRzV2l0aCgnaHR0cCcpICYmICFjbGVhbklkLm1hdGNoKC9ebWFuZ2EtW2EtejAtOV0rJC9pKSkge1xyXG4gICAgICAgICAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBhcGlVcmwgPSBgJHtjZmcuYmFzZVVybH0vYXBpL21hbmdhLyR7Y2xlYW5JZH0vY2hhcHRlcnM/bGltaXQ9LTEmb2Zmc2V0PTBgO1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgc2VydmVyRmV0Y2goYXBpVXJsLCB7ICdBY2NlcHQnOiAnYXBwbGljYXRpb24vanNvbicsICdSZWZlcmVyJzogY2ZnLmJhc2VVcmwgKyAnLycgfSk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKHJlc3BvbnNlLm9rKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGRhdGEgPSBKU09OLnBhcnNlKGF3YWl0IHJlc3BvbnNlLnRleHQoKSk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJzID0gZGF0YT8uZGF0YT8uY2hhcHRlcnMgfHwgZGF0YT8uY2hhcHRlcnM7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGlmIChBcnJheS5pc0FycmF5KGNoYXB0ZXJzKSkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIGNoYXB0ZXJzLm1hcChjaCA9PiAoe1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIGlkOiBgJHtjbGVhbklkfS8ke2NoLmNoYXB0ZXJfc2x1Z31gLFxyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIHRpdGxlOiBjaC5jaGFwdGVyX25hbWUgfHwgYENoYXB0ZXIgJHtjaC5jaGFwdGVyX251bX1gLFxyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJOdW1iZXI6IGNoLmNoYXB0ZXJfbnVtLFxyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIHVybDogYCR7Y2ZnLmJhc2VVcmx9L21hbmdhLyR7Y2xlYW5JZH0vJHtjaC5jaGFwdGVyX3NsdWd9YCxcclxuICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICB1cGxvYWREYXRlOiBjaC51cGRhdGVkX2F0ID8gRGF0ZS5wYXJzZShjaC51cGRhdGVkX2F0KSA6IHVuZGVmaW5lZCxcclxuICAgICAgICAgICAgICAgICAgICAgICAgICAgIH0pKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH0gY2F0Y2ggeyB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vIEZhbGxiYWNrIHRvIEhUTUxcclxuICAgICAgICAgICAgbGV0IHVybCA9IGluaXRpYWxVcmwsIGh0bWw7XHJcbiAgICAgICAgICAgIHRyeSB7IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTsgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICAgICAgaWYgKHVybC5pbmNsdWRlcygnY2hhcG1hbmdhbmF0by50bycpKSB7IHVybCA9IHVybC5yZXBsYWNlKCdjaGFwbWFuZ2FuYXRvLnRvJywgJ25hdG9tYW5nYS5jb20nKTsgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpOyB9XHJcbiAgICAgICAgICAgICAgICBlbHNlIHRocm93IGU7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuICAgICAgICAgICAgY29uc3QgY2hhcHRlcnMgPSBbXTtcclxuXHJcbiAgICAgICAgICAgIGZvciAoY29uc3QgbGluayBvZiBkb2MucXVlcnlTZWxlY3RvckFsbChzZWxlY3RvcnMuY2hhcHRlckxpbmspKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBocmVmID0gbGluay5ocmVmIHx8IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcbiAgICAgICAgICAgICAgICBjb25zdCB0ZXh0ID0gbGluay50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9jaGFwdGVyW18tXT8oXFxkKyg/OlsuXy1dXFxkKyk/KS9pKSB8fCB0ZXh0Lm1hdGNoKC9jaGFwdGVyXFxzKihcXGQrKD86XFwuXFxkKyk/KS9pKTtcclxuICAgICAgICAgICAgICAgIGlmICghbWF0Y2gpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJOdW1iZXIgPSBwYXJzZUZsb2F0KG1hdGNoWzFdLnJlcGxhY2UoL1tfLV0vZywgJy4nKSk7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBwYXJlbnRSb3cgPSBsaW5rLmNsb3Nlc3QoJy5yb3csIGxpLCB0cicpO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgdGltZUVsID0gcGFyZW50Um93Py5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5jaGFwdGVyRGF0ZSk7XHJcbiAgICAgICAgICAgICAgICBjb25zdCB1cGxvYWREYXRlID0gdGltZUVsID8gRGF0ZS5wYXJzZSh0aW1lRWwudGV4dENvbnRlbnQgfHwgdGltZUVsLmdldEF0dHJpYnV0ZSgndGl0bGUnKSB8fCAnJykgOiB1bmRlZmluZWQ7XHJcblxyXG4gICAgICAgICAgICAgICAgY2hhcHRlcnMucHVzaCh7XHJcbiAgICAgICAgICAgICAgICAgICAgaWQ6IGAke21hbmdhSWR9L2NoYXB0ZXItJHttYXRjaFsxXX1gLFxyXG4gICAgICAgICAgICAgICAgICAgIHRpdGxlOiB0ZXh0IHx8IGBDaGFwdGVyICR7Y2hhcHRlck51bWJlcn1gLFxyXG4gICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJOdW1iZXIsXHJcbiAgICAgICAgICAgICAgICAgICAgdXJsOiBocmVmLnN0YXJ0c1dpdGgoJ2h0dHAnKSA/IGhyZWYgOiBjZmcuYmFzZVVybCArIGhyZWYsXHJcbiAgICAgICAgICAgICAgICAgICAgdXBsb2FkRGF0ZTogaXNOYU4odXBsb2FkRGF0ZSkgPyB1bmRlZmluZWQgOiB1cGxvYWREYXRlLFxyXG4gICAgICAgICAgICAgICAgfSk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGNvbnN0IHNlZW4gPSBuZXcgU2V0KCk7XHJcbiAgICAgICAgICAgIHJldHVybiBjaGFwdGVycy5maWx0ZXIoY2ggPT4geyBpZiAoc2Vlbi5oYXMoY2guY2hhcHRlck51bWJlcikpIHJldHVybiBmYWxzZTsgc2Vlbi5hZGQoY2guY2hhcHRlck51bWJlcik7IHJldHVybiB0cnVlOyB9KVxyXG4gICAgICAgICAgICAgICAgLnNvcnQoKGEsIGIpID0+IGIuY2hhcHRlck51bWJlciAtIGEuY2hhcHRlck51bWJlcik7XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0Q2hhcHRlclBhZ2VzKGNoYXB0ZXJJZCkge1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKGAke2NmZy5iYXNlVXJsfS9tYW5nYS8ke2NoYXB0ZXJJZH1gKSk7XHJcbiAgICAgICAgICAgIGNvbnN0IGNvbnRhaW5lciA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5yZWFkZXJDb250YWluZXIpO1xyXG5cclxuICAgICAgICAgICAgaWYgKCFjb250YWluZXIpIHtcclxuICAgICAgICAgICAgICAgIGNvbnNvbGUud2FybihgWyR7Y2ZnLm5hbWV9XSBObyByZWFkZXIgY29udGFpbmVyIGZvdW5kYCk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gW107XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGltYWdlcyA9IGNvbnRhaW5lci5xdWVyeVNlbGVjdG9yQWxsKCdpbWcnKTtcclxuICAgICAgICAgICAgY29uc3QgY2FuZGlkYXRlcyA9IFtdO1xyXG5cclxuICAgICAgICAgICAgLy8gQ29sbGVjdCBhbGwgdmFsaWQgaW1hZ2UgVVJMc1xyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGltZyBvZiBpbWFnZXMpIHtcclxuICAgICAgICAgICAgICAgIGxldCBzcmMgPSBpbWcuc3JjIHx8IGltZy5nZXRBdHRyaWJ1dGUoJ2RhdGEtc3JjJykgfHwgaW1nLmdldEF0dHJpYnV0ZSgnZGF0YS1vcmlnaW5hbCcpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFzcmMpIGNvbnRpbnVlO1xyXG4gICAgICAgICAgICAgICAgaWYgKHNyYy5zdGFydHNXaXRoKCcvLycpKSBzcmMgPSAnaHR0cHM6JyArIHNyYztcclxuICAgICAgICAgICAgICAgIGlmICghc3JjLnN0YXJ0c1dpdGgoJ2h0dHAnKSkgY29udGludWU7XHJcbiAgICAgICAgICAgICAgICBjYW5kaWRhdGVzLnB1c2goc3JjKTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgaWYgKGNhbmRpZGF0ZXMubGVuZ3RoID09PSAwKSByZXR1cm4gW107XHJcbiAgICAgICAgICAgIGlmIChjYW5kaWRhdGVzLmxlbmd0aCA9PT0gMSkgcmV0dXJuIGNhbmRpZGF0ZXM7IC8vIFNpbmdsZSBpbWFnZSwgY2FuJ3QgY2x1c3RlclxyXG5cclxuICAgICAgICAgICAgLy8gRXh0cmFjdCBkb21haW4rcGF0aCBwYXR0ZXJuIGZvciBjbHVzdGVyaW5nXHJcbiAgICAgICAgICAgIGZ1bmN0aW9uIGdldFVybFBhdHRlcm4odXJsKSB7XHJcbiAgICAgICAgICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHUgPSBuZXcgVVJMKHVybCk7XHJcbiAgICAgICAgICAgICAgICAgICAgLy8gR2V0IGRvbWFpbiArIGZpcnN0IDIgcGF0aCBzZWdtZW50cyBhcyBwYXR0ZXJuXHJcbiAgICAgICAgICAgICAgICAgICAgY29uc3QgcGF0aFBhcnRzID0gdS5wYXRobmFtZS5zcGxpdCgnLycpLmZpbHRlcihCb29sZWFuKS5zbGljZSgwLCAyKTtcclxuICAgICAgICAgICAgICAgICAgICByZXR1cm4gdS5ob3N0bmFtZSArICcvJyArIHBhdGhQYXJ0cy5qb2luKCcvJyk7XHJcbiAgICAgICAgICAgICAgICB9IGNhdGNoIHsgcmV0dXJuIHVybDsgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBDb3VudCBwYXR0ZXJucyB0byBmaW5kIHRoZSBtYWpvcml0eSAobWFuZ2EgaW1hZ2VzKVxyXG4gICAgICAgICAgICBjb25zdCBwYXR0ZXJuQ291bnRzID0ge307XHJcbiAgICAgICAgICAgIGZvciAoY29uc3QgdXJsIG9mIGNhbmRpZGF0ZXMpIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHBhdHRlcm4gPSBnZXRVcmxQYXR0ZXJuKHVybCk7XHJcbiAgICAgICAgICAgICAgICBwYXR0ZXJuQ291bnRzW3BhdHRlcm5dID0gKHBhdHRlcm5Db3VudHNbcGF0dGVybl0gfHwgMCkgKyAxO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBGaW5kIHRoZSBtb3N0IGNvbW1vbiBwYXR0ZXJuIChtYW5nYSBwYWdlcylcclxuICAgICAgICAgICAgbGV0IG1ham9yaXR5UGF0dGVybiA9ICcnO1xyXG4gICAgICAgICAgICBsZXQgbWF4Q291bnQgPSAwO1xyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IFtwYXR0ZXJuLCBjb3VudF0gb2YgT2JqZWN0LmVudHJpZXMocGF0dGVybkNvdW50cykpIHtcclxuICAgICAgICAgICAgICAgIGlmIChjb3VudCA+IG1heENvdW50KSB7XHJcbiAgICAgICAgICAgICAgICAgICAgbWF4Q291bnQgPSBjb3VudDtcclxuICAgICAgICAgICAgICAgICAgICBtYWpvcml0eVBhdHRlcm4gPSBwYXR0ZXJuO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBGaWx0ZXI6IGtlZXAgb25seSBVUkxzIG1hdGNoaW5nIG1ham9yaXR5IHBhdHRlcm5cclxuICAgICAgICAgICAgY29uc3QgcGFnZXMgPSBbXTtcclxuICAgICAgICAgICAgZm9yIChjb25zdCB1cmwgb2YgY2FuZGlkYXRlcykge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcGF0dGVybiA9IGdldFVybFBhdHRlcm4odXJsKTtcclxuICAgICAgICAgICAgICAgIGlmIChwYXR0ZXJuID09PSBtYWpvcml0eVBhdHRlcm4pIHtcclxuICAgICAgICAgICAgICAgICAgICBwYWdlcy5wdXNoKHVybCk7XHJcbiAgICAgICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIEZpbHRlcmVkIG91dGxpZXI6ICR7dXJsLnN1YnN0cmluZygwLCA2MCl9Li4uYCk7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIHJldHVybiBwYWdlcztcclxuICAgICAgICB9LFxyXG4gICAgfTtcclxufVxyXG5cclxubW9kdWxlLmV4cG9ydHMgPSB7IGNyZWF0ZU1hbmdhQm94U291cmNlLCBERUZBVUxUX1NFTEVDVE9SUywgREVGQVVMVF9IRUFERVJTLCBERUZBVUxUX0dFTlJFUywgRklMVEVSX0dSSUQgfTtcclxuIiwgIi8qKlxyXG4gKiBNYW5nYWJhdHMgc291cmNlIC0gTWFuZ2FCb3ggdmFyaWFudFxyXG4gKi9cclxuY29uc3QgeyBjcmVhdGVNYW5nYUJveFNvdXJjZSB9ID0gcmVxdWlyZSgnLi4vLi4vbGliL3RoZW1lcy9NYW5nYUJveC9NYW5nYUJveEJhc2UnKTtcclxuXHJcbm1vZHVsZS5leHBvcnRzID0gY3JlYXRlTWFuZ2FCb3hTb3VyY2Uoe1xyXG4gICAgYmFzZVVybDogJ2h0dHBzOi8vd3d3Lm1hbmdhYmF0cy5jb20nLFxyXG4gICAgbmFtZTogJ01hbmdhYmF0cycsXHJcbiAgICBpZDogJ21hbmdhYmF0cycsXHJcbiAgICB0YWNoaXlvbWlOYW1lczogWydNYW5nYWJhdHMnLCAnTWFuZ2FCYXRzJ10sXHJcbiAgICBoYXNDaGFwdGVyQXBpOiB0cnVlLFxyXG4gICAgY292ZXJTZXJ2ZXI6ICdodHRwczovL2ltZy1yMS4yeHN0b3JhZ2UuY29tL3RodW1iJyxcclxufSk7XHJcbiJdLAogICJtYXBwaW5ncyI6ICI7Ozs7OztBQUFBO0FBQUEsMkJBQUFBLFVBQUFDLFNBQUE7QUFlQSxhQUFTLE1BQU0sSUFBSTtBQUNmLGFBQU8sSUFBSSxRQUFRLGFBQVcsV0FBVyxTQUFTLEVBQUUsQ0FBQztBQUFBLElBQ3pEO0FBUUEsYUFBUyxjQUFjLE1BQU07QUFDekIsYUFBTyxLQUFLLFVBQVUsS0FBSyxFQUN0QixRQUFRLG9CQUFvQixFQUFFLEVBQzlCLFFBQVEsU0FBUyxHQUFHO0FBQUEsSUFDN0I7QUFRQSxhQUFTLGFBQWEsTUFBTTtBQUN4QixZQUFNLGtCQUFrQixPQUFPLGNBQWMsY0FBYyxZQUFZO0FBQ3ZFLFVBQUksaUJBQWlCO0FBQ2pCLGVBQU8sZ0JBQWdCLElBQUk7QUFBQSxNQUMvQjtBQUVBLFlBQU0sU0FBUyxJQUFJLFVBQVU7QUFDN0IsYUFBTyxPQUFPLGdCQUFnQixNQUFNLFdBQVc7QUFBQSxJQUNuRDtBQVFBLGFBQVMsT0FBTyxLQUFLLFNBQVM7QUFDMUIsVUFBSSxDQUFDO0FBQUssZUFBTztBQUNqQixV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O0FBQUEsVUFDSjtBQUdBLGdCQUFNLFFBQVEsQ0FBQztBQUNmLHFCQUFXLE9BQU8sWUFBWTtBQUMxQixrQkFBTSxVQUFVLGNBQWMsR0FBRztBQUNqQyxnQkFBSSxZQUFZLGlCQUFpQjtBQUM3QixvQkFBTSxLQUFLLEdBQUc7QUFBQSxZQUNsQixPQUFPO0FBQ0gsc0JBQVEsSUFBSSxJQUFJLElBQUksSUFBSSx1QkFBdUIsSUFBSSxVQUFVLEdBQUcsRUFBRSxDQUFDLEtBQUs7QUFBQSxZQUM1RTtBQUFBLFVBQ0o7QUFFQSxpQkFBTztBQUFBLFFBQ1g7QUFBQSxNQUNKO0FBQUEsSUFDSjtBQUVBLElBQUFGLFFBQU8sVUFBVSxFQUFFLHNCQUFBQyx1QkFBc0IsbUJBQW1CLGlCQUFpQixnQkFBZ0IsWUFBWTtBQUFBO0FBQUE7OztBQ2hlekcsSUFBTSxFQUFFLHFCQUFxQixJQUFJO0FBRWpDLE9BQU8sVUFBVSxxQkFBcUI7QUFBQSxFQUNsQyxTQUFTO0FBQUEsRUFDVCxNQUFNO0FBQUEsRUFDTixJQUFJO0FBQUEsRUFDSixnQkFBZ0IsQ0FBQyxhQUFhLFdBQVc7QUFBQSxFQUN6QyxlQUFlO0FBQUEsRUFDZixhQUFhO0FBQ2pCLENBQUM7IiwKICAibmFtZXMiOiBbImV4cG9ydHMiLCAibW9kdWxlIiwgImV4cG9ydHMiLCAibW9kdWxlIiwgImNyZWF0ZU1hbmdhQm94U291cmNlIiwgImNoYXB0ZXJzIl0KfQo=
