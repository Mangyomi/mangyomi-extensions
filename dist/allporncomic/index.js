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

// lib/themes/Madara/MadaraBase.js
var require_MadaraBase = __commonJS({
  "lib/themes/Madara/MadaraBase.js"(exports2, module2) {
    var { delay, parseHTMLDoc, fixUrl, createRateLimiter } = require_BaseSource();
    var DEFAULT_CONFIG = {
      // Required - must be overridden
      baseUrl: "",
      name: "Madara",
      id: "madara",
      // Rate limiting
      rateLimit: 300,
      // Path configurations
      mangaSubString: "manga",
      // Date format pattern (for parsing dates)
      dateFormat: "MMMM dd, yyyy",
      // Whether to use new chapter AJAX endpoint
      useNewChapterEndpoint: true,
      // Custom AJAX action for chapter list (some sites use 'ajax_chap' instead of 'manga_get_chapters')
      chapterAjaxAction: "manga_get_chapters",
      // Form parameter name for manga ID (some sites use 'post_id' instead of 'manga')
      chapterFormParam: "manga",
      // Custom headers for sites with anti-bot protection (merged with defaults)
      customHeaders: {},
      // Tachiyomi source names this extension maps to
      tachiyomiNames: []
    };
    var DEFAULT_SELECTORS = {
      // List pages
      mangaItem: "div.page-item-detail, .manga__item",
      mangaLink: "div.post-title a, .manga__item a",
      mangaCover: "img",
      nextPage: "div.nav-previous a, a.nextpostslink, nav.navigation-ajax",
      // Search
      searchItem: "div.c-tabs-item__content, .manga__item",
      searchLink: "div.post-title a",
      // Details page
      detailTitle: "div.post-title h1, div.post-title h3, #manga-title h1",
      detailCover: "div.summary_image img",
      detailDescription: "div.description-summary div.summary__content, div.manga-excerpt",
      detailAuthor: "div.author-content a, div.manga-authors a",
      detailArtist: "div.artist-content a",
      detailStatus: "div.summary-content",
      detailGenres: "div.genres-content a",
      detailTags: "div.tags-content a",
      // Note: altName and seriesType are found via custom logic, not selectors
      // Chapter list
      chaptersHolder: "div[id^=manga-chapters-holder]",
      chapterItem: "li.wp-manga-chapter",
      chapterLink: "a",
      chapterDate: "span.chapter-release-date, span.chapter-release-date i",
      // Reader
      pageBreak: "div.page-break img, li.blocks-gallery-item img, .reading-content img"
    };
    var STATUS_COMPLETED = ["completed", "completo", "completado", "conclu\xEDdo", "finalizado", "termin\xE9", "ho\xE0n th\xE0nh"];
    var STATUS_ONGOING = ["ongoing", "em lan\xE7amento", "en cours", "updating", "ativo", "devam ediyor", "\u0111ang ti\u1EBFn h\xE0nh"];
    var STATUS_HIATUS = ["on hold", "pausado", "en espera", "beklemede", "\u0111ang ch\u1EDD"];
    var STATUS_CANCELLED = ["canceled", "cancelled", "cancelado", "iptal edildi", "\u0111\xE3 h\u1EE7y"];
    var DEFAULT_HEADERS = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.5"
    };
    function createMadaraSource2(config) {
      const cfg = { ...DEFAULT_CONFIG, ...config };
      const selectors = { ...DEFAULT_SELECTORS, ...config.selectors };
      const rateLimiter = createRateLimiter(cfg.rateLimit);
      async function fetchPage(url, retries = 2, useBrowser = false) {
        await rateLimiter.wait();
        if (useBrowser && typeof browserFetch === "function") {
          console.log(`[${cfg.name}] Using browserFetch for:`, url);
          const response = await browserFetch(url);
          if (!response.ok)
            throw new Error(`HTTP ${response.status}: browserFetch failed`);
          return response.text();
        }
        try {
          const response = await fetch(url, {
            headers: {
              ...DEFAULT_HEADERS,
              "Referer": cfg.baseUrl + "/",
              ...cfg.customHeaders
            }
          });
          if (response.status === 429) {
            if (retries > 0) {
              console.warn(`[${cfg.name}] Rate limited, waiting...`);
              await delay(2e3 + Math.random() * 1e3);
              return fetchPage(url, retries - 1);
            }
            throw new Error("HTTP 429: Rate Limit Exceeded");
          }
          if (response.status === 522 || response.status === 403 || response.status === 401 || response.status === 503) {
            let body = "";
            try {
              body = await response.text();
            } catch {
            }
            if (body.includes("cf-browser-verification") || body.includes("Just a moment") || response.status === 522) {
              if (typeof browserFetch === "function") {
                console.log(`[${cfg.name}] Cloudflare detected, using browserFetch...`);
                return fetchPage(url, retries, true);
              }
              if (typeof requestCloudflareSession === "function") {
                console.log(`[${cfg.name}] Requesting Cloudflare session...`);
                const result = await requestCloudflareSession(url);
                if (result.success) {
                  await delay(500);
                  return fetchPage(url, retries);
                }
              }
            }
            throw new Error(`HTTP ${response.status}: Cloudflare or server error`);
          }
          if (!response.ok) {
            throw new Error(`HTTP ${response.status} fetching ${url}`);
          }
          return response.text();
        } catch (error) {
          if (retries > 0 && typeof browserFetch === "function") {
            console.log(`[${cfg.name}] Connection error, trying browserFetch:`, error.message);
            return fetchPage(url, retries - 1, true);
          }
          if (retries > 0) {
            await delay(1e3);
            return fetchPage(url, retries - 1);
          }
          throw error;
        }
      }
      async function postRequest(url, formData, retries = 2) {
        await rateLimiter.wait();
        try {
          const response = await fetch(url, {
            method: "POST",
            headers: {
              ...DEFAULT_HEADERS,
              "Referer": cfg.baseUrl + "/",
              "X-Requested-With": "XMLHttpRequest",
              "Content-Type": "application/x-www-form-urlencoded",
              ...cfg.customHeaders
            },
            body: formData
          });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          return response.text();
        } catch (error) {
          if (retries > 0) {
            await delay(1e3);
            return postRequest(url, formData, retries - 1);
          }
          throw error;
        }
      }
      function imageFromElement(element) {
        if (!element)
          return null;
        let src = element.dataset?.src || element.getAttribute("data-src");
        if (src && !src.includes("dflazy") && !src.includes("placeholder") && !src.includes("/themes/madara/images/")) {
          return src;
        }
        src = element.dataset?.lazySrc || element.getAttribute("data-lazy-src");
        if (src && !src.includes("dflazy") && !src.includes("placeholder") && !src.includes("/themes/madara/images/")) {
          return src;
        }
        const srcset = element.dataset?.srcset || element.getAttribute("data-srcset") || element.getAttribute("srcset");
        if (srcset) {
          const firstUrl = srcset.split(",")[0].trim().split(" ")[0];
          if (firstUrl && firstUrl.startsWith("http") && !firstUrl.includes("dflazy")) {
            return firstUrl;
          }
        }
        src = element.dataset?.cfsrc || element.getAttribute("data-cfsrc");
        if (src && !src.includes("dflazy") && !src.includes("placeholder") && !src.includes("/themes/madara/images/")) {
          return src;
        }
        src = element.src || element.getAttribute("src");
        if (src && !src.includes("dflazy") && !src.includes("placeholder") && !src.includes("/themes/madara/images/")) {
          return src;
        }
        return null;
      }
      function parseStatus(statusText) {
        if (!statusText)
          return "unknown";
        const status = statusText.toLowerCase().trim();
        if (STATUS_COMPLETED.some((s) => status.includes(s)))
          return "completed";
        if (STATUS_ONGOING.some((s) => status.includes(s)))
          return "ongoing";
        if (STATUS_HIATUS.some((s) => status.includes(s)))
          return "hiatus";
        if (STATUS_CANCELLED.some((s) => status.includes(s)))
          return "cancelled";
        return "unknown";
      }
      function parseRelativeDate(dateString) {
        const now = Date.now();
        const match = dateString.match(/(\d+)/);
        if (!match)
          return now;
        const num = parseInt(match[1], 10);
        const str = dateString.toLowerCase();
        if (str.includes("second"))
          return now - num * 1e3;
        if (str.includes("minute") || str.includes("min"))
          return now - num * 60 * 1e3;
        if (str.includes("hour"))
          return now - num * 60 * 60 * 1e3;
        if (str.includes("day"))
          return now - num * 24 * 60 * 60 * 1e3;
        if (str.includes("week"))
          return now - num * 7 * 24 * 60 * 60 * 1e3;
        if (str.includes("month"))
          return now - num * 30 * 24 * 60 * 60 * 1e3;
        if (str.includes("year"))
          return now - num * 365 * 24 * 60 * 60 * 1e3;
        return now;
      }
      function parseChapterDate(dateText) {
        if (!dateText)
          return Date.now();
        dateText = dateText.trim();
        if (dateText.toLowerCase().includes("ago"))
          return parseRelativeDate(dateText);
        if (dateText.toLowerCase().includes("yesterday"))
          return Date.now() - 24 * 60 * 60 * 1e3;
        if (dateText.toLowerCase().includes("today"))
          return Date.now();
        const parsed = Date.parse(dateText);
        return isNaN(parsed) ? Date.now() : parsed;
      }
      function extractSlug(url) {
        const match = url.match(new RegExp(`/${cfg.mangaSubString}/([^/]+)`));
        return match ? match[1].replace(/\/$/, "") : null;
      }
      function parseMangaList(doc, itemSelector, linkSelector) {
        const items = [];
        const mangaItems = doc.querySelectorAll(itemSelector);
        for (const item of mangaItems) {
          try {
            const titleLink = item.querySelector(linkSelector);
            if (!titleLink)
              continue;
            const title = titleLink.textContent.trim();
            const mangaUrl = titleLink.getAttribute("href");
            const slug = extractSlug(mangaUrl);
            if (!slug)
              continue;
            let img = item.querySelector(".item-thumb img, .c-image-hover img");
            if (!img) {
              img = item.querySelector("img");
            }
            const coverUrl = img ? imageFromElement(img) : null;
            items.push({
              id: slug,
              title,
              coverUrl: fixUrl(coverUrl, cfg.baseUrl)
            });
          } catch {
          }
        }
        return items;
      }
      function hasNextPage(doc) {
        return !!doc.querySelector(selectors.nextPage);
      }
      return {
        getTachiyomiSourceNames: () => cfg.tachiyomiNames.length ? cfg.tachiyomiNames : [cfg.name],
        getImageHeaders: () => ({
          "Referer": cfg.baseUrl + "/",
          "User-Agent": DEFAULT_HEADERS["User-Agent"]
        }),
        async getPopularManga(page) {
          const pageStr = page === 1 ? "" : `page/${page}/`;
          const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${pageStr}?m_orderby=views`;
          const html = await fetchPage(url);
          const doc = parseHTMLDoc(html);
          return {
            manga: parseMangaList(doc, selectors.mangaItem, selectors.mangaLink),
            hasNextPage: hasNextPage(doc)
          };
        },
        async getLatestManga(page) {
          const pageStr = page === 1 ? "" : `page/${page}/`;
          const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${pageStr}?m_orderby=latest`;
          const html = await fetchPage(url);
          const doc = parseHTMLDoc(html);
          return {
            manga: parseMangaList(doc, selectors.mangaItem, selectors.mangaLink),
            hasNextPage: hasNextPage(doc)
          };
        },
        async searchManga(query, page) {
          const pageStr = page === 1 ? "" : `page/${page}/`;
          const url = `${cfg.baseUrl}/${pageStr}?s=${encodeURIComponent(query)}&post_type=wp-manga`;
          const html = await fetchPage(url);
          const doc = parseHTMLDoc(html);
          return {
            manga: parseMangaList(doc, selectors.searchItem, selectors.searchLink),
            hasNextPage: hasNextPage(doc)
          };
        },
        async getMangaDetails(mangaId) {
          const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${mangaId}/`;
          const html = await fetchPage(url);
          const doc = parseHTMLDoc(html);
          const titleEl = doc.querySelector(selectors.detailTitle);
          const title = titleEl ? titleEl.textContent.trim() : mangaId;
          const thumbEl = doc.querySelector(selectors.detailCover);
          console.log(`[${cfg.name}] Cover selector: ${selectors.detailCover}`);
          console.log(`[${cfg.name}] Cover element found:`, !!thumbEl);
          if (thumbEl) {
            console.log(`[${cfg.name}] Cover element HTML:`, thumbEl.outerHTML?.substring(0, 200));
          }
          const rawThumb = thumbEl ? imageFromElement(thumbEl) : null;
          console.log(`[${cfg.name}] Raw thumbnail from imageFromElement:`, rawThumb);
          const thumbnail = rawThumb ? fixUrl(rawThumb, cfg.baseUrl) : null;
          console.log(`[${cfg.name}] Final thumbnail URL:`, thumbnail);
          const descEl = doc.querySelector(selectors.detailDescription);
          let description = "";
          if (descEl) {
            const paragraphs = descEl.querySelectorAll("p");
            if (paragraphs.length > 0) {
              description = Array.from(paragraphs).map((p) => p.textContent.trim()).join("\n\n");
            } else {
              description = descEl.textContent.trim();
            }
          }
          const authorEl = doc.querySelector(selectors.detailAuthor);
          const author = authorEl ? authorEl.textContent.trim() : null;
          const artistEl = doc.querySelector(selectors.detailArtist);
          const artist = artistEl ? artistEl.textContent.trim() : null;
          const statusEl = doc.querySelector(selectors.detailStatus);
          const status = statusEl ? parseStatus(statusEl.textContent) : "unknown";
          const genreEls = doc.querySelectorAll(selectors.detailGenres);
          const genres = Array.from(genreEls).map((el) => el.textContent.trim());
          let altTitles = [];
          const postContentItems = doc.querySelectorAll(".post-content_item");
          for (const item of postContentItems) {
            const heading = item.querySelector(".summary-heading, h5");
            if (heading && heading.textContent.toLowerCase().includes("alt")) {
              const content = item.querySelector(".summary-content");
              if (content) {
                altTitles = [content.textContent.trim()];
                break;
              }
            }
          }
          return {
            id: mangaId,
            title,
            coverUrl: thumbnail,
            description,
            author,
            artist,
            status,
            genres,
            altTitles,
            url
          };
        },
        async getChapterList(mangaId) {
          const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${mangaId}/`;
          const html = await fetchPage(url);
          const doc = parseHTMLDoc(html);
          const chaptersHolder = doc.querySelector(selectors.chaptersHolder);
          let chapterElements = doc.querySelectorAll(selectors.chapterItem);
          if (chapterElements.length === 0 && chaptersHolder) {
            const mangaIdAttr = chaptersHolder.getAttribute("data-id");
            if (cfg.useNewChapterEndpoint) {
              try {
                const ajaxUrl = `${cfg.baseUrl}/${cfg.mangaSubString}/${mangaId}/ajax/chapters/`;
                const ajaxHtml = await postRequest(ajaxUrl, "");
                const ajaxDoc = parseHTMLDoc(ajaxHtml);
                chapterElements = ajaxDoc.querySelectorAll(selectors.chapterItem);
              } catch (e) {
                console.warn(`[${cfg.name}] New chapter endpoint failed:`, e.message);
              }
            }
            if (chapterElements.length === 0 && mangaIdAttr) {
              try {
                const formData = `action=${cfg.chapterAjaxAction}&${cfg.chapterFormParam}=${mangaIdAttr}`;
                const ajaxUrl = `${cfg.baseUrl}/wp-admin/admin-ajax.php`;
                const ajaxHtml = await postRequest(ajaxUrl, formData);
                const ajaxDoc = parseHTMLDoc(ajaxHtml);
                chapterElements = ajaxDoc.querySelectorAll(selectors.chapterItem);
              } catch (e) {
                console.warn(`[${cfg.name}] Old chapter endpoint failed:`, e.message);
              }
            }
          }
          const chapters = [];
          for (const element of chapterElements) {
            const linkEl = element.querySelector(selectors.chapterLink);
            if (!linkEl)
              continue;
            const chapterUrl = linkEl.getAttribute("href");
            const chapterName = linkEl.textContent.trim();
            const chapterMatch = chapterUrl.match(/\/([^\/]+)\/?$/);
            if (!chapterMatch)
              continue;
            const chapterSlug = chapterMatch[1];
            let chapterNumber = 0;
            let numMatch = chapterName.match(/(?:chapter|ch\.?)[- ]?(\d+(?:\.\d+)?)/i);
            if (numMatch) {
              chapterNumber = parseFloat(numMatch[1]);
            } else {
              const slugNumMatch = chapterSlug.match(/(?:chapter|ch|ep|episode)[- ]?(\d+(?:\.\d+)?)/i);
              if (slugNumMatch) {
                chapterNumber = parseFloat(slugNumMatch[1]);
              } else {
                const anyNumMatch = chapterName.match(/(\d+(?:\.\d+)?)/);
                if (anyNumMatch) {
                  chapterNumber = parseFloat(anyNumMatch[1]);
                }
              }
            }
            const dateEl = element.querySelector(selectors.chapterDate);
            const dateText = dateEl ? dateEl.textContent.trim() : null;
            const uploadDate = dateText ? parseChapterDate(dateText) : Date.now();
            chapters.push({
              id: `${mangaId}/${chapterSlug}`,
              name: chapterName,
              chapterNumber,
              uploadDate
            });
          }
          chapters.sort((a, b) => b.chapterNumber - a.chapterNumber);
          return chapters;
        },
        async getChapterPages(chapterId) {
          const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${chapterId}/?style=list`;
          const html = await fetchPage(url);
          const doc = parseHTMLDoc(html);
          const pages = [];
          const pageElements = doc.querySelectorAll(selectors.pageBreak);
          for (const img of pageElements) {
            const src = imageFromElement(img);
            if (src && !src.includes("logo") && !src.includes("icon") && !src.includes("avatar")) {
              pages.push(src.trim());
            }
          }
          return pages;
        }
      };
    }
    module2.exports = { createMadaraSource: createMadaraSource2, DEFAULT_SELECTORS, DEFAULT_HEADERS };
  }
});

// sources/allporncomic/source.js
var { createMadaraSource } = require_MadaraBase();
module.exports = createMadaraSource({
  baseUrl: "https://allporncomic.com",
  name: "AllPornComic",
  id: "allporncomic",
  // Custom path - uses "porncomic" instead of "manga"
  mangaSubString: "porncomic",
  // Rate limiting
  rateLimit: 500,
  tachiyomiNames: ["AllPornComic"]
});
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZS5qcyIsICIuLi8uLi9saWIvdGhlbWVzL01hZGFyYS9NYWRhcmFCYXNlLmpzIiwgIi4uLy4uL3NvdXJjZXMvYWxscG9ybmNvbWljL3NvdXJjZS5qcyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiLyoqXHJcbiAqIEBmaWxlb3ZlcnZpZXcgQ29yZSB1dGlsaXRpZXMgc2hhcmVkIGFjcm9zcyBhbGwgZXh0ZW5zaW9ucy5cclxuICogVGhlc2UgYXJlIHRydWx5IGNvbW1vbiBoZWxwZXJzIC0gTk9UIHRoZSBtYWluIGV4dGVuc2lvbiBsb2dpYy5cclxuICogRWFjaCBleHRlbnNpb24gaW1wbGVtZW50cyBpdHMgb3duIG1ldGhvZHMsIGltcG9ydGluZyB1dGlsaXRpZXMgYXMgbmVlZGVkLlxyXG4gKi9cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBVdGlsaXR5IEZ1bmN0aW9ucyAoY2FuIGJlIGltcG9ydGVkIGJ5IGV4dGVuc2lvbnMpXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIERlbGF5IGV4ZWN1dGlvbiBmb3Igc3BlY2lmaWVkIG1pbGxpc2Vjb25kcy5cclxuICogQHBhcmFtIHtudW1iZXJ9IG1zIC0gTWlsbGlzZWNvbmRzIHRvIHdhaXRcclxuICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XHJcbiAqL1xyXG5mdW5jdGlvbiBkZWxheShtcykge1xyXG4gICAgcmV0dXJuIG5ldyBQcm9taXNlKHJlc29sdmUgPT4gc2V0VGltZW91dChyZXNvbHZlLCBtcykpO1xyXG59XHJcblxyXG4vKipcclxuICogTm9ybWFsaXplIGRpYWNyaXRpY3MgaW4gc2x1Z3MgKFx1MDBFNFx1MjE5MmEsIFx1MDBGNlx1MjE5Mm8sIFx1MDBGQ1x1MjE5MnUsIGV0Yy4pXHJcbiAqIEZpeGVzIGJyb2tlbiBzbHVncyB3aGVyZSBzcGVjaWFsIGNoYXJhY3RlcnMgYXJlIHN0cmlwcGVkIGluc3RlYWQgb2Ygbm9ybWFsaXplZC5cclxuICogQHBhcmFtIHtzdHJpbmd9IHNsdWcgLSBSYXcgc2x1Z1xyXG4gKiBAcmV0dXJucyB7c3RyaW5nfSAtIE5vcm1hbGl6ZWQgc2x1Z1xyXG4gKi9cclxuZnVuY3Rpb24gbm9ybWFsaXplU2x1ZyhzbHVnKSB7XHJcbiAgICByZXR1cm4gc2x1Zy5ub3JtYWxpemUoJ05GRCcpXHJcbiAgICAgICAgLnJlcGxhY2UoL1tcXHUwMzAwLVxcdTAzNmZdL2csICcnKSAvLyBSZW1vdmUgZGlhY3JpdGljYWwgbWFya3NcclxuICAgICAgICAucmVwbGFjZSgvW1x1MjAxNFx1MjAxM10vZywgJy0nKTsgLy8gSGFuZGxlIGVtLWRhc2gvZW4tZGFzaFxyXG59XHJcblxyXG4vKipcclxuICogUGFyc2UgSFRNTCBzdHJpbmcgaW50byBhIERPTSBkb2N1bWVudC5cclxuICogVXNlcyBzYW5kYm94LXByb3ZpZGVkIHBhcnNlSFRNTCBvciBmYWxscyBiYWNrIHRvIERPTVBhcnNlci5cclxuICogQHBhcmFtIHtzdHJpbmd9IGh0bWwgLSBIVE1MIHN0cmluZyB0byBwYXJzZVxyXG4gKiBAcmV0dXJucyB7RG9jdW1lbnR9XHJcbiAqL1xyXG5mdW5jdGlvbiBwYXJzZUhUTUxEb2MoaHRtbCkge1xyXG4gICAgY29uc3QgZ2xvYmFsUGFyc2VIVE1MID0gdHlwZW9mIHBhcnNlSFRNTCAhPT0gJ3VuZGVmaW5lZCcgPyBwYXJzZUhUTUwgOiBudWxsO1xyXG4gICAgaWYgKGdsb2JhbFBhcnNlSFRNTCkge1xyXG4gICAgICAgIHJldHVybiBnbG9iYWxQYXJzZUhUTUwoaHRtbCk7XHJcbiAgICB9XHJcbiAgICAvLyBGYWxsYmFjayBmb3Igbm9uLXNhbmRib3hlZCBlbnZpcm9ubWVudHMgKGRldmVsb3BtZW50KVxyXG4gICAgY29uc3QgcGFyc2VyID0gbmV3IERPTVBhcnNlcigpO1xyXG4gICAgcmV0dXJuIHBhcnNlci5wYXJzZUZyb21TdHJpbmcoaHRtbCwgJ3RleHQvaHRtbCcpO1xyXG59XHJcblxyXG4vKipcclxuICogRml4IHByb3RvY29sLXJlbGF0aXZlIG9yIHJlbGF0aXZlIFVSTHMuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSB1cmwgLSBVUkwgdG8gZml4XHJcbiAqIEBwYXJhbSB7c3RyaW5nfSBiYXNlVXJsIC0gQmFzZSBVUkwgZm9yIHJlbGF0aXZlIHBhdGhzXHJcbiAqIEByZXR1cm5zIHtzdHJpbmd9XHJcbiAqL1xyXG5mdW5jdGlvbiBmaXhVcmwodXJsLCBiYXNlVXJsKSB7XHJcbiAgICBpZiAoIXVybCkgcmV0dXJuICcnO1xyXG4gICAgaWYgKHVybC5zdGFydHNXaXRoKCcvLycpKSByZXR1cm4gJ2h0dHBzOicgKyB1cmw7XHJcbiAgICBpZiAodXJsLnN0YXJ0c1dpdGgoJy8nKSkgcmV0dXJuIGJhc2VVcmwgKyB1cmw7XHJcbiAgICByZXR1cm4gdXJsO1xyXG59XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gQWQgRmlsdGVyaW5nIFBhdHRlcm5zXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIENvbW1vbiBhZCBuZXR3b3JrIFVSTCBwYXR0ZXJucyB0byBmaWx0ZXIgb3V0LlxyXG4gKi9cclxuY29uc3QgQURfVVJMX1BBVFRFUk5TID0gW1xyXG4gICAgJ2RvdWJsZWNsaWNrJyxcclxuICAgICdnb29nbGVzeW5kaWNhdGlvbicsXHJcbiAgICAnYWRzZXJ2aWNlJyxcclxuICAgICdhbWF6b24tYWRzeXN0ZW0nLFxyXG4gICAgJ2Fkcy4nLFxyXG4gICAgJ2Jhbm5lcicsXHJcbiAgICAnc291bG1hdGUnLFxyXG4gICAgJ3dlYm5vdmVsJyxcclxuICAgICdkYXRpbmcnLFxyXG4gICAgJ2JldHRpbmcnLFxyXG4gICAgJ2Nhc2lubycsXHJcbl07XHJcblxyXG4vKipcclxuICogQ2hlY2sgaWYgVVJMIGlzIGxpa2VseSBhbiBhZC5cclxuICogQHBhcmFtIHtzdHJpbmd9IHVybCAtIFVSTCB0byBjaGVja1xyXG4gKiBAcmV0dXJucyB7Ym9vbGVhbn1cclxuICovXHJcbmZ1bmN0aW9uIGlzQWRVcmwodXJsKSB7XHJcbiAgICBjb25zdCBsb3dlciA9IHVybC50b0xvd2VyQ2FzZSgpO1xyXG4gICAgcmV0dXJuIEFEX1VSTF9QQVRURVJOUy5zb21lKHBhdHRlcm4gPT4gbG93ZXIuaW5jbHVkZXMocGF0dGVybikpO1xyXG59XHJcblxyXG4vKipcclxuICogQ29tbW9uIGFkLXJlbGF0ZWQgSFRNTCBjb250ZW50IHBhdHRlcm5zLlxyXG4gKi9cclxuY29uc3QgQURfQ09OVEVOVF9QQVRURVJOUyA9IFtcclxuICAgICdhZHZlcnRpc2VtZW50JyxcclxuICAgICdzcG9uc29yJyxcclxuICAgICdwcm9tb3RlZCcsXHJcbiAgICAnc291bG1hdGUnLFxyXG4gICAgJ2RhdGluZycsXHJcbl07XHJcblxyXG4vKipcclxuICogQ2hlY2sgaWYgZWxlbWVudCBpcyBsaWtlbHkgYW4gYWQgYmFzZWQgb24gY29udGVudC9jbGFzcy5cclxuICogQHBhcmFtIHtFbGVtZW50fSBlbCAtIEVsZW1lbnQgdG8gY2hlY2tcclxuICogQHJldHVybnMge2Jvb2xlYW59XHJcbiAqL1xyXG5mdW5jdGlvbiBpc0FkRWxlbWVudChlbCkge1xyXG4gICAgY29uc3QgaHRtbCA9IGVsLmlubmVySFRNTD8udG9Mb3dlckNhc2UoKSB8fCAnJztcclxuICAgIGNvbnN0IGNsYXNzTmFtZSA9IGVsLmNsYXNzTmFtZT8udG9Mb3dlckNhc2UoKSB8fCAnJztcclxuXHJcbiAgICBpZiAoY2xhc3NOYW1lLmluY2x1ZGVzKCdhZCcpKSByZXR1cm4gdHJ1ZTtcclxuICAgIHJldHVybiBBRF9DT05URU5UX1BBVFRFUk5TLnNvbWUocGF0dGVybiA9PiBodG1sLmluY2x1ZGVzKHBhdHRlcm4pKTtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIFJhdGUgTGltaXRpbmdcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogQ3JlYXRlIGEgcmF0ZSBsaW1pdGVyIGZvciBhIHNvdXJjZS5cclxuICogQHBhcmFtIHtudW1iZXJ9IG1pbkludGVydmFsIC0gTWluaW11bSBtaWxsaXNlY29uZHMgYmV0d2VlbiByZXF1ZXN0c1xyXG4gKiBAcmV0dXJucyB7e3dhaXQ6ICgpID0+IFByb21pc2U8dm9pZD59fVxyXG4gKi9cclxuZnVuY3Rpb24gY3JlYXRlUmF0ZUxpbWl0ZXIobWluSW50ZXJ2YWwgPSA2MDApIHtcclxuICAgIGxldCBsYXN0UmVxdWVzdFRpbWUgPSAwO1xyXG5cclxuICAgIHJldHVybiB7XHJcbiAgICAgICAgYXN5bmMgd2FpdCgpIHtcclxuICAgICAgICAgICAgY29uc3Qgbm93ID0gRGF0ZS5ub3coKTtcclxuICAgICAgICAgICAgY29uc3QgdGltZVNpbmNlTGFzdCA9IG5vdyAtIGxhc3RSZXF1ZXN0VGltZTtcclxuICAgICAgICAgICAgaWYgKHRpbWVTaW5jZUxhc3QgPCBtaW5JbnRlcnZhbCkge1xyXG4gICAgICAgICAgICAgICAgYXdhaXQgZGVsYXkobWluSW50ZXJ2YWwgLSB0aW1lU2luY2VMYXN0KTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICBsYXN0UmVxdWVzdFRpbWUgPSBEYXRlLm5vdygpO1xyXG4gICAgICAgIH1cclxuICAgIH07XHJcbn1cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBFeHBvcnRzXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxubW9kdWxlLmV4cG9ydHMgPSB7XHJcbiAgICAvLyBVdGlsaXRpZXNcclxuICAgIGRlbGF5LFxyXG4gICAgbm9ybWFsaXplU2x1ZyxcclxuICAgIHBhcnNlSFRNTERvYyxcclxuICAgIGZpeFVybCxcclxuXHJcbiAgICAvLyBBZCBmaWx0ZXJpbmdcclxuICAgIEFEX1VSTF9QQVRURVJOUyxcclxuICAgIEFEX0NPTlRFTlRfUEFUVEVSTlMsXHJcbiAgICBpc0FkVXJsLFxyXG4gICAgaXNBZEVsZW1lbnQsXHJcblxyXG4gICAgLy8gUmF0ZSBsaW1pdGluZ1xyXG4gICAgY3JlYXRlUmF0ZUxpbWl0ZXIsXHJcbn07XHJcbiIsICIvKipcclxuICogQGZpbGVvdmVydmlldyBNYWRhcmEgVGhlbWUgRmFjdG9yeVxyXG4gKiBDcmVhdGVzIGEgY29tcGxldGUgc291cmNlIGltcGxlbWVudGF0aW9uIGZyb20gYSBzaW1wbGUgY29uZmlnLlxyXG4gKiBNYWRhcmEgaXMgYSBwb3B1bGFyIFdvcmRQcmVzcyB0aGVtZSB1c2VkIGJ5IG1hbnkgbWFuZ2Egc2l0ZXMuXHJcbiAqIFxyXG4gKiBVc2FnZTpcclxuICogICBjb25zdCBjb25maWcgPSB7IGJhc2VVcmw6ICdodHRwczovL21hbmh1YXVzLm9yZycsIG5hbWU6ICdNYW5odWFVUycsIC4uLiB9O1xyXG4gKiAgIG1vZHVsZS5leHBvcnRzID0gY3JlYXRlTWFkYXJhU291cmNlKGNvbmZpZyk7XHJcbiAqL1xyXG5cclxuY29uc3QgeyBkZWxheSwgcGFyc2VIVE1MRG9jLCBmaXhVcmwsIGNyZWF0ZVJhdGVMaW1pdGVyIH0gPSByZXF1aXJlKCcuLi8uLi9jb3JlL0Jhc2VTb3VyY2UnKTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBEZWZhdWx0IENvbmZpZ3VyYXRpb25cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5jb25zdCBERUZBVUxUX0NPTkZJRyA9IHtcclxuICAgIC8vIFJlcXVpcmVkIC0gbXVzdCBiZSBvdmVycmlkZGVuXHJcbiAgICBiYXNlVXJsOiAnJyxcclxuICAgIG5hbWU6ICdNYWRhcmEnLFxyXG4gICAgaWQ6ICdtYWRhcmEnLFxyXG5cclxuICAgIC8vIFJhdGUgbGltaXRpbmdcclxuICAgIHJhdGVMaW1pdDogMzAwLFxyXG5cclxuICAgIC8vIFBhdGggY29uZmlndXJhdGlvbnNcclxuICAgIG1hbmdhU3ViU3RyaW5nOiAnbWFuZ2EnLFxyXG5cclxuICAgIC8vIERhdGUgZm9ybWF0IHBhdHRlcm4gKGZvciBwYXJzaW5nIGRhdGVzKVxyXG4gICAgZGF0ZUZvcm1hdDogJ01NTU0gZGQsIHl5eXknLFxyXG5cclxuICAgIC8vIFdoZXRoZXIgdG8gdXNlIG5ldyBjaGFwdGVyIEFKQVggZW5kcG9pbnRcclxuICAgIHVzZU5ld0NoYXB0ZXJFbmRwb2ludDogdHJ1ZSxcclxuXHJcbiAgICAvLyBDdXN0b20gQUpBWCBhY3Rpb24gZm9yIGNoYXB0ZXIgbGlzdCAoc29tZSBzaXRlcyB1c2UgJ2FqYXhfY2hhcCcgaW5zdGVhZCBvZiAnbWFuZ2FfZ2V0X2NoYXB0ZXJzJylcclxuICAgIGNoYXB0ZXJBamF4QWN0aW9uOiAnbWFuZ2FfZ2V0X2NoYXB0ZXJzJyxcclxuXHJcbiAgICAvLyBGb3JtIHBhcmFtZXRlciBuYW1lIGZvciBtYW5nYSBJRCAoc29tZSBzaXRlcyB1c2UgJ3Bvc3RfaWQnIGluc3RlYWQgb2YgJ21hbmdhJylcclxuICAgIGNoYXB0ZXJGb3JtUGFyYW06ICdtYW5nYScsXHJcblxyXG4gICAgLy8gQ3VzdG9tIGhlYWRlcnMgZm9yIHNpdGVzIHdpdGggYW50aS1ib3QgcHJvdGVjdGlvbiAobWVyZ2VkIHdpdGggZGVmYXVsdHMpXHJcbiAgICBjdXN0b21IZWFkZXJzOiB7fSxcclxuXHJcbiAgICAvLyBUYWNoaXlvbWkgc291cmNlIG5hbWVzIHRoaXMgZXh0ZW5zaW9uIG1hcHMgdG9cclxuICAgIHRhY2hpeW9taU5hbWVzOiBbXSxcclxufTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBEZWZhdWx0IFNlbGVjdG9yc1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbmNvbnN0IERFRkFVTFRfU0VMRUNUT1JTID0ge1xyXG4gICAgLy8gTGlzdCBwYWdlc1xyXG4gICAgbWFuZ2FJdGVtOiAnZGl2LnBhZ2UtaXRlbS1kZXRhaWwsIC5tYW5nYV9faXRlbScsXHJcbiAgICBtYW5nYUxpbms6ICdkaXYucG9zdC10aXRsZSBhLCAubWFuZ2FfX2l0ZW0gYScsXHJcbiAgICBtYW5nYUNvdmVyOiAnaW1nJyxcclxuICAgIG5leHRQYWdlOiAnZGl2Lm5hdi1wcmV2aW91cyBhLCBhLm5leHRwb3N0c2xpbmssIG5hdi5uYXZpZ2F0aW9uLWFqYXgnLFxyXG5cclxuICAgIC8vIFNlYXJjaFxyXG4gICAgc2VhcmNoSXRlbTogJ2Rpdi5jLXRhYnMtaXRlbV9fY29udGVudCwgLm1hbmdhX19pdGVtJyxcclxuICAgIHNlYXJjaExpbms6ICdkaXYucG9zdC10aXRsZSBhJyxcclxuXHJcbiAgICAvLyBEZXRhaWxzIHBhZ2VcclxuICAgIGRldGFpbFRpdGxlOiAnZGl2LnBvc3QtdGl0bGUgaDEsIGRpdi5wb3N0LXRpdGxlIGgzLCAjbWFuZ2EtdGl0bGUgaDEnLFxyXG4gICAgZGV0YWlsQ292ZXI6ICdkaXYuc3VtbWFyeV9pbWFnZSBpbWcnLFxyXG4gICAgZGV0YWlsRGVzY3JpcHRpb246ICdkaXYuZGVzY3JpcHRpb24tc3VtbWFyeSBkaXYuc3VtbWFyeV9fY29udGVudCwgZGl2Lm1hbmdhLWV4Y2VycHQnLFxyXG4gICAgZGV0YWlsQXV0aG9yOiAnZGl2LmF1dGhvci1jb250ZW50IGEsIGRpdi5tYW5nYS1hdXRob3JzIGEnLFxyXG4gICAgZGV0YWlsQXJ0aXN0OiAnZGl2LmFydGlzdC1jb250ZW50IGEnLFxyXG4gICAgZGV0YWlsU3RhdHVzOiAnZGl2LnN1bW1hcnktY29udGVudCcsXHJcbiAgICBkZXRhaWxHZW5yZXM6ICdkaXYuZ2VucmVzLWNvbnRlbnQgYScsXHJcbiAgICBkZXRhaWxUYWdzOiAnZGl2LnRhZ3MtY29udGVudCBhJyxcclxuICAgIC8vIE5vdGU6IGFsdE5hbWUgYW5kIHNlcmllc1R5cGUgYXJlIGZvdW5kIHZpYSBjdXN0b20gbG9naWMsIG5vdCBzZWxlY3RvcnNcclxuXHJcbiAgICAvLyBDaGFwdGVyIGxpc3RcclxuICAgIGNoYXB0ZXJzSG9sZGVyOiAnZGl2W2lkXj1tYW5nYS1jaGFwdGVycy1ob2xkZXJdJyxcclxuICAgIGNoYXB0ZXJJdGVtOiAnbGkud3AtbWFuZ2EtY2hhcHRlcicsXHJcbiAgICBjaGFwdGVyTGluazogJ2EnLFxyXG4gICAgY2hhcHRlckRhdGU6ICdzcGFuLmNoYXB0ZXItcmVsZWFzZS1kYXRlLCBzcGFuLmNoYXB0ZXItcmVsZWFzZS1kYXRlIGknLFxyXG5cclxuICAgIC8vIFJlYWRlclxyXG4gICAgcGFnZUJyZWFrOiAnZGl2LnBhZ2UtYnJlYWsgaW1nLCBsaS5ibG9ja3MtZ2FsbGVyeS1pdGVtIGltZywgLnJlYWRpbmctY29udGVudCBpbWcnLFxyXG59O1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIFN0YXR1cyBNYXBwaW5nc1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbmNvbnN0IFNUQVRVU19DT01QTEVURUQgPSBbJ2NvbXBsZXRlZCcsICdjb21wbGV0bycsICdjb21wbGV0YWRvJywgJ2NvbmNsdVx1MDBFRGRvJywgJ2ZpbmFsaXphZG8nLCAndGVybWluXHUwMEU5JywgJ2hvXHUwMEUwbiB0aFx1MDBFMG5oJ107XHJcbmNvbnN0IFNUQVRVU19PTkdPSU5HID0gWydvbmdvaW5nJywgJ2VtIGxhblx1MDBFN2FtZW50bycsICdlbiBjb3VycycsICd1cGRhdGluZycsICdhdGl2bycsICdkZXZhbSBlZGl5b3InLCAnXHUwMTExYW5nIHRpXHUxRUJGbiBoXHUwMEUwbmgnXTtcclxuY29uc3QgU1RBVFVTX0hJQVRVUyA9IFsnb24gaG9sZCcsICdwYXVzYWRvJywgJ2VuIGVzcGVyYScsICdiZWtsZW1lZGUnLCAnXHUwMTExYW5nIGNoXHUxRUREJ107XHJcbmNvbnN0IFNUQVRVU19DQU5DRUxMRUQgPSBbJ2NhbmNlbGVkJywgJ2NhbmNlbGxlZCcsICdjYW5jZWxhZG8nLCAnaXB0YWwgZWRpbGRpJywgJ1x1MDExMVx1MDBFMyBoXHUxRUU3eSddO1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIERlZmF1bHQgSGVhZGVyc1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbmNvbnN0IERFRkFVTFRfSEVBREVSUyA9IHtcclxuICAgICdVc2VyLUFnZW50JzogJ01vemlsbGEvNS4wIChXaW5kb3dzIE5UIDEwLjA7IFdpbjY0OyB4NjQpIEFwcGxlV2ViS2l0LzUzNy4zNiAoS0hUTUwsIGxpa2UgR2Vja28pIENocm9tZS8xMjAuMC4wLjAgU2FmYXJpLzUzNy4zNicsXHJcbiAgICAnQWNjZXB0JzogJ3RleHQvaHRtbCxhcHBsaWNhdGlvbi94aHRtbCt4bWwsYXBwbGljYXRpb24veG1sO3E9MC45LGltYWdlL3dlYnAsKi8qO3E9MC44JyxcclxuICAgICdBY2NlcHQtTGFuZ3VhZ2UnOiAnZW4tVVMsZW47cT0wLjUnLFxyXG59O1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIEZhY3RvcnkgRnVuY3Rpb25cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogQ3JlYXRlIGEgY29tcGxldGUgTWFkYXJhIHNvdXJjZSBmcm9tIGNvbmZpZy5cclxuICogQHBhcmFtIHtPYmplY3R9IGNvbmZpZyAtIFNvdXJjZSBjb25maWd1cmF0aW9uXHJcbiAqIEByZXR1cm5zIHtPYmplY3R9IC0gQ29tcGxldGUgc291cmNlIGltcGxlbWVudGF0aW9uXHJcbiAqL1xyXG5mdW5jdGlvbiBjcmVhdGVNYWRhcmFTb3VyY2UoY29uZmlnKSB7XHJcbiAgICBjb25zdCBjZmcgPSB7IC4uLkRFRkFVTFRfQ09ORklHLCAuLi5jb25maWcgfTtcclxuICAgIGNvbnN0IHNlbGVjdG9ycyA9IHsgLi4uREVGQVVMVF9TRUxFQ1RPUlMsIC4uLmNvbmZpZy5zZWxlY3RvcnMgfTtcclxuICAgIGNvbnN0IHJhdGVMaW1pdGVyID0gY3JlYXRlUmF0ZUxpbWl0ZXIoY2ZnLnJhdGVMaW1pdCk7XHJcblxyXG4gICAgLy8gPT09PT09PT09PSBIVFRQIENsaWVudCB3aXRoIENsb3VkZmxhcmUgSGFuZGxpbmcgPT09PT09PT09PVxyXG4gICAgYXN5bmMgZnVuY3Rpb24gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyA9IDIsIHVzZUJyb3dzZXIgPSBmYWxzZSkge1xyXG4gICAgICAgIGF3YWl0IHJhdGVMaW1pdGVyLndhaXQoKTtcclxuXHJcbiAgICAgICAgLy8gVXNlIGJyb3dzZXJGZXRjaCBmb3Igc2l0ZXMgd2l0aCBDbG91ZGZsYXJlIHByb3RlY3Rpb25cclxuICAgICAgICBpZiAodXNlQnJvd3NlciAmJiB0eXBlb2YgYnJvd3NlckZldGNoID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIFVzaW5nIGJyb3dzZXJGZXRjaCBmb3I6YCwgdXJsKTtcclxuICAgICAgICAgICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBicm93c2VyRmV0Y2godXJsKTtcclxuICAgICAgICAgICAgaWYgKCFyZXNwb25zZS5vaykgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzcG9uc2Uuc3RhdHVzfTogYnJvd3NlckZldGNoIGZhaWxlZGApO1xyXG4gICAgICAgICAgICByZXR1cm4gcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBmZXRjaCh1cmwsIHtcclxuICAgICAgICAgICAgICAgIGhlYWRlcnM6IHtcclxuICAgICAgICAgICAgICAgICAgICAuLi5ERUZBVUxUX0hFQURFUlMsXHJcbiAgICAgICAgICAgICAgICAgICAgJ1JlZmVyZXInOiBjZmcuYmFzZVVybCArICcvJyxcclxuICAgICAgICAgICAgICAgICAgICAuLi5jZmcuY3VzdG9tSGVhZGVycyxcclxuICAgICAgICAgICAgICAgIH0sXHJcbiAgICAgICAgICAgIH0pO1xyXG5cclxuICAgICAgICAgICAgaWYgKHJlc3BvbnNlLnN0YXR1cyA9PT0gNDI5KSB7XHJcbiAgICAgICAgICAgICAgICBpZiAocmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zb2xlLndhcm4oYFske2NmZy5uYW1lfV0gUmF0ZSBsaW1pdGVkLCB3YWl0aW5nLi4uYCk7XHJcbiAgICAgICAgICAgICAgICAgICAgYXdhaXQgZGVsYXkoMjAwMCArIE1hdGgucmFuZG9tKCkgKiAxMDAwKTtcclxuICAgICAgICAgICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyAtIDEpO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdIVFRQIDQyOTogUmF0ZSBMaW1pdCBFeGNlZWRlZCcpO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBIYW5kbGUgQ2xvdWRmbGFyZSBjaGFsbGVuZ2VzXHJcbiAgICAgICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDUyMiB8fCByZXNwb25zZS5zdGF0dXMgPT09IDQwMyB8fCByZXNwb25zZS5zdGF0dXMgPT09IDQwMSB8fCByZXNwb25zZS5zdGF0dXMgPT09IDUwMykge1xyXG4gICAgICAgICAgICAgICAgbGV0IGJvZHkgPSAnJztcclxuICAgICAgICAgICAgICAgIHRyeSB7IGJvZHkgPSBhd2FpdCByZXNwb25zZS50ZXh0KCk7IH0gY2F0Y2ggeyB9XHJcblxyXG4gICAgICAgICAgICAgICAgaWYgKGJvZHkuaW5jbHVkZXMoJ2NmLWJyb3dzZXItdmVyaWZpY2F0aW9uJykgfHwgYm9keS5pbmNsdWRlcygnSnVzdCBhIG1vbWVudCcpIHx8IHJlc3BvbnNlLnN0YXR1cyA9PT0gNTIyKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgLy8gVHJ5IGJyb3dzZXJGZXRjaCBmaXJzdCAoc2hhcmVzIGNvb2tpZXMpXHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKHR5cGVvZiBicm93c2VyRmV0Y2ggPT09ICdmdW5jdGlvbicpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gQ2xvdWRmbGFyZSBkZXRlY3RlZCwgdXNpbmcgYnJvd3NlckZldGNoLi4uYCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzLCB0cnVlKTtcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICAgICAgLy8gVHJ5IHJlcXVlc3RDbG91ZGZsYXJlU2Vzc2lvbiBhcyBmYWxsYmFja1xyXG4gICAgICAgICAgICAgICAgICAgIGlmICh0eXBlb2YgcmVxdWVzdENsb3VkZmxhcmVTZXNzaW9uID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIFJlcXVlc3RpbmcgQ2xvdWRmbGFyZSBzZXNzaW9uLi4uYCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IHJlc3VsdCA9IGF3YWl0IHJlcXVlc3RDbG91ZGZsYXJlU2Vzc2lvbih1cmwpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBpZiAocmVzdWx0LnN1Y2Nlc3MpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDUwMCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoYEhUVFAgJHtyZXNwb25zZS5zdGF0dXN9OiBDbG91ZGZsYXJlIG9yIHNlcnZlciBlcnJvcmApO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XHJcbiAgICAgICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoYEhUVFAgJHtyZXNwb25zZS5zdGF0dXN9IGZldGNoaW5nICR7dXJsfWApO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICByZXR1cm4gcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgICAgIH0gY2F0Y2ggKGVycm9yKSB7XHJcbiAgICAgICAgICAgIC8vIElmIGNvbm5lY3Rpb24gZmFpbHMsIHRyeSBicm93c2VyRmV0Y2hcclxuICAgICAgICAgICAgaWYgKHJldHJpZXMgPiAwICYmIHR5cGVvZiBicm93c2VyRmV0Y2ggPT09ICdmdW5jdGlvbicpIHtcclxuICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIENvbm5lY3Rpb24gZXJyb3IsIHRyeWluZyBicm93c2VyRmV0Y2g6YCwgZXJyb3IubWVzc2FnZSk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyAtIDEsIHRydWUpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGlmIChyZXRyaWVzID4gMCkge1xyXG4gICAgICAgICAgICAgICAgYXdhaXQgZGVsYXkoMTAwMCk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyAtIDEpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIHRocm93IGVycm9yO1xyXG4gICAgICAgIH1cclxuICAgIH1cclxuXHJcbiAgICBhc3luYyBmdW5jdGlvbiBwb3N0UmVxdWVzdCh1cmwsIGZvcm1EYXRhLCByZXRyaWVzID0gMikge1xyXG4gICAgICAgIGF3YWl0IHJhdGVMaW1pdGVyLndhaXQoKTtcclxuXHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBmZXRjaCh1cmwsIHtcclxuICAgICAgICAgICAgICAgIG1ldGhvZDogJ1BPU1QnLFxyXG4gICAgICAgICAgICAgICAgaGVhZGVyczoge1xyXG4gICAgICAgICAgICAgICAgICAgIC4uLkRFRkFVTFRfSEVBREVSUyxcclxuICAgICAgICAgICAgICAgICAgICAnUmVmZXJlcic6IGNmZy5iYXNlVXJsICsgJy8nLFxyXG4gICAgICAgICAgICAgICAgICAgICdYLVJlcXVlc3RlZC1XaXRoJzogJ1hNTEh0dHBSZXF1ZXN0JyxcclxuICAgICAgICAgICAgICAgICAgICAnQ29udGVudC1UeXBlJzogJ2FwcGxpY2F0aW9uL3gtd3d3LWZvcm0tdXJsZW5jb2RlZCcsXHJcbiAgICAgICAgICAgICAgICAgICAgLi4uY2ZnLmN1c3RvbUhlYWRlcnMsXHJcbiAgICAgICAgICAgICAgICB9LFxyXG4gICAgICAgICAgICAgICAgYm9keTogZm9ybURhdGEsXHJcbiAgICAgICAgICAgIH0pO1xyXG5cclxuICAgICAgICAgICAgaWYgKCFyZXNwb25zZS5vaykge1xyXG4gICAgICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzcG9uc2Uuc3RhdHVzfWApO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICByZXR1cm4gcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgICAgIH0gY2F0Y2ggKGVycm9yKSB7XHJcbiAgICAgICAgICAgIGlmIChyZXRyaWVzID4gMCkge1xyXG4gICAgICAgICAgICAgICAgYXdhaXQgZGVsYXkoMTAwMCk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gcG9zdFJlcXVlc3QodXJsLCBmb3JtRGF0YSwgcmV0cmllcyAtIDEpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIHRocm93IGVycm9yO1xyXG4gICAgICAgIH1cclxuICAgIH1cclxuXHJcbiAgICAvLyA9PT09PT09PT09IFBhcnNpbmcgSGVscGVycyA9PT09PT09PT09XHJcbiAgICBmdW5jdGlvbiBpbWFnZUZyb21FbGVtZW50KGVsZW1lbnQpIHtcclxuICAgICAgICBpZiAoIWVsZW1lbnQpIHJldHVybiBudWxsO1xyXG5cclxuICAgICAgICAvLyBUcnkgbXVsdGlwbGUgbWV0aG9kcyB0byBnZXQgdGhlIGFjdHVhbCBpbWFnZSBVUkxcclxuICAgICAgICAvLyBVc2UgZGlyZWN0IHByb3BlcnR5IGFjY2VzcyBmaXJzdCAobGlrZSBNYW5nYUJveCB0aGVtZSksIHRoZW4gZ2V0QXR0cmlidXRlXHJcblxyXG4gICAgICAgIC8vIENoZWNrIGRhdGEtc3JjIGF0dHJpYnV0ZSAobGF6eSBsb2FkaW5nKSAtIGJvdGggdmlhIHByb3BlcnR5IGFuZCBnZXRBdHRyaWJ1dGVcclxuICAgICAgICBsZXQgc3JjID0gZWxlbWVudC5kYXRhc2V0Py5zcmMgfHwgZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ2RhdGEtc3JjJyk7XHJcbiAgICAgICAgaWYgKHNyYyAmJiAhc3JjLmluY2x1ZGVzKCdkZmxhenknKSAmJiAhc3JjLmluY2x1ZGVzKCdwbGFjZWhvbGRlcicpICYmICFzcmMuaW5jbHVkZXMoJy90aGVtZXMvbWFkYXJhL2ltYWdlcy8nKSkge1xyXG4gICAgICAgICAgICByZXR1cm4gc3JjO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgLy8gQ2hlY2sgZGF0YS1sYXp5LXNyY1xyXG4gICAgICAgIHNyYyA9IGVsZW1lbnQuZGF0YXNldD8ubGF6eVNyYyB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZSgnZGF0YS1sYXp5LXNyYycpO1xyXG4gICAgICAgIGlmIChzcmMgJiYgIXNyYy5pbmNsdWRlcygnZGZsYXp5JykgJiYgIXNyYy5pbmNsdWRlcygncGxhY2Vob2xkZXInKSAmJiAhc3JjLmluY2x1ZGVzKCcvdGhlbWVzL21hZGFyYS9pbWFnZXMvJykpIHtcclxuICAgICAgICAgICAgcmV0dXJuIHNyYztcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIC8vIENoZWNrIGRhdGEtc3Jjc2V0IG9yIHNyY3NldCAtIGdldCB0aGUgZmlyc3QgVVJMIChzbWFsbGVyLCBmYXN0ZXIpXHJcbiAgICAgICAgY29uc3Qgc3Jjc2V0ID0gZWxlbWVudC5kYXRhc2V0Py5zcmNzZXQgfHwgZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ2RhdGEtc3Jjc2V0JykgfHwgZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ3NyY3NldCcpO1xyXG4gICAgICAgIGlmIChzcmNzZXQpIHtcclxuICAgICAgICAgICAgY29uc3QgZmlyc3RVcmwgPSBzcmNzZXQuc3BsaXQoJywnKVswXS50cmltKCkuc3BsaXQoJyAnKVswXTtcclxuICAgICAgICAgICAgaWYgKGZpcnN0VXJsICYmIGZpcnN0VXJsLnN0YXJ0c1dpdGgoJ2h0dHAnKSAmJiAhZmlyc3RVcmwuaW5jbHVkZXMoJ2RmbGF6eScpKSB7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gZmlyc3RVcmw7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIC8vIENoZWNrIGRhdGEtY2ZzcmMgKENsb3VkZmxhcmUpXHJcbiAgICAgICAgc3JjID0gZWxlbWVudC5kYXRhc2V0Py5jZnNyYyB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZSgnZGF0YS1jZnNyYycpO1xyXG4gICAgICAgIGlmIChzcmMgJiYgIXNyYy5pbmNsdWRlcygnZGZsYXp5JykgJiYgIXNyYy5pbmNsdWRlcygncGxhY2Vob2xkZXInKSAmJiAhc3JjLmluY2x1ZGVzKCcvdGhlbWVzL21hZGFyYS9pbWFnZXMvJykpIHtcclxuICAgICAgICAgICAgcmV0dXJuIHNyYztcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIC8vIEZpbmFsbHkgdHJ5IHNyYyAtIGRpcmVjdCBwcm9wZXJ0eSBvciBnZXRBdHRyaWJ1dGVcclxuICAgICAgICBzcmMgPSBlbGVtZW50LnNyYyB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZSgnc3JjJyk7XHJcbiAgICAgICAgaWYgKHNyYyAmJiAhc3JjLmluY2x1ZGVzKCdkZmxhenknKSAmJiAhc3JjLmluY2x1ZGVzKCdwbGFjZWhvbGRlcicpICYmICFzcmMuaW5jbHVkZXMoJy90aGVtZXMvbWFkYXJhL2ltYWdlcy8nKSkge1xyXG4gICAgICAgICAgICByZXR1cm4gc3JjO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIG51bGw7XHJcbiAgICB9XHJcblxyXG4gICAgZnVuY3Rpb24gcGFyc2VTdGF0dXMoc3RhdHVzVGV4dCkge1xyXG4gICAgICAgIGlmICghc3RhdHVzVGV4dCkgcmV0dXJuICd1bmtub3duJztcclxuICAgICAgICBjb25zdCBzdGF0dXMgPSBzdGF0dXNUZXh0LnRvTG93ZXJDYXNlKCkudHJpbSgpO1xyXG4gICAgICAgIGlmIChTVEFUVVNfQ09NUExFVEVELnNvbWUocyA9PiBzdGF0dXMuaW5jbHVkZXMocykpKSByZXR1cm4gJ2NvbXBsZXRlZCc7XHJcbiAgICAgICAgaWYgKFNUQVRVU19PTkdPSU5HLnNvbWUocyA9PiBzdGF0dXMuaW5jbHVkZXMocykpKSByZXR1cm4gJ29uZ29pbmcnO1xyXG4gICAgICAgIGlmIChTVEFUVVNfSElBVFVTLnNvbWUocyA9PiBzdGF0dXMuaW5jbHVkZXMocykpKSByZXR1cm4gJ2hpYXR1cyc7XHJcbiAgICAgICAgaWYgKFNUQVRVU19DQU5DRUxMRUQuc29tZShzID0+IHN0YXR1cy5pbmNsdWRlcyhzKSkpIHJldHVybiAnY2FuY2VsbGVkJztcclxuICAgICAgICByZXR1cm4gJ3Vua25vd24nO1xyXG4gICAgfVxyXG5cclxuICAgIGZ1bmN0aW9uIHBhcnNlUmVsYXRpdmVEYXRlKGRhdGVTdHJpbmcpIHtcclxuICAgICAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xyXG4gICAgICAgIGNvbnN0IG1hdGNoID0gZGF0ZVN0cmluZy5tYXRjaCgvKFxcZCspLyk7XHJcbiAgICAgICAgaWYgKCFtYXRjaCkgcmV0dXJuIG5vdztcclxuXHJcbiAgICAgICAgY29uc3QgbnVtID0gcGFyc2VJbnQobWF0Y2hbMV0sIDEwKTtcclxuICAgICAgICBjb25zdCBzdHIgPSBkYXRlU3RyaW5nLnRvTG93ZXJDYXNlKCk7XHJcblxyXG4gICAgICAgIGlmIChzdHIuaW5jbHVkZXMoJ3NlY29uZCcpKSByZXR1cm4gbm93IC0gbnVtICogMTAwMDtcclxuICAgICAgICBpZiAoc3RyLmluY2x1ZGVzKCdtaW51dGUnKSB8fCBzdHIuaW5jbHVkZXMoJ21pbicpKSByZXR1cm4gbm93IC0gbnVtICogNjAgKiAxMDAwO1xyXG4gICAgICAgIGlmIChzdHIuaW5jbHVkZXMoJ2hvdXInKSkgcmV0dXJuIG5vdyAtIG51bSAqIDYwICogNjAgKiAxMDAwO1xyXG4gICAgICAgIGlmIChzdHIuaW5jbHVkZXMoJ2RheScpKSByZXR1cm4gbm93IC0gbnVtICogMjQgKiA2MCAqIDYwICogMTAwMDtcclxuICAgICAgICBpZiAoc3RyLmluY2x1ZGVzKCd3ZWVrJykpIHJldHVybiBub3cgLSBudW0gKiA3ICogMjQgKiA2MCAqIDYwICogMTAwMDtcclxuICAgICAgICBpZiAoc3RyLmluY2x1ZGVzKCdtb250aCcpKSByZXR1cm4gbm93IC0gbnVtICogMzAgKiAyNCAqIDYwICogNjAgKiAxMDAwO1xyXG4gICAgICAgIGlmIChzdHIuaW5jbHVkZXMoJ3llYXInKSkgcmV0dXJuIG5vdyAtIG51bSAqIDM2NSAqIDI0ICogNjAgKiA2MCAqIDEwMDA7XHJcblxyXG4gICAgICAgIHJldHVybiBub3c7XHJcbiAgICB9XHJcblxyXG4gICAgZnVuY3Rpb24gcGFyc2VDaGFwdGVyRGF0ZShkYXRlVGV4dCkge1xyXG4gICAgICAgIGlmICghZGF0ZVRleHQpIHJldHVybiBEYXRlLm5vdygpO1xyXG4gICAgICAgIGRhdGVUZXh0ID0gZGF0ZVRleHQudHJpbSgpO1xyXG5cclxuICAgICAgICBpZiAoZGF0ZVRleHQudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnYWdvJykpIHJldHVybiBwYXJzZVJlbGF0aXZlRGF0ZShkYXRlVGV4dCk7XHJcbiAgICAgICAgaWYgKGRhdGVUZXh0LnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoJ3llc3RlcmRheScpKSByZXR1cm4gRGF0ZS5ub3coKSAtIDI0ICogNjAgKiA2MCAqIDEwMDA7XHJcbiAgICAgICAgaWYgKGRhdGVUZXh0LnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoJ3RvZGF5JykpIHJldHVybiBEYXRlLm5vdygpO1xyXG5cclxuICAgICAgICBjb25zdCBwYXJzZWQgPSBEYXRlLnBhcnNlKGRhdGVUZXh0KTtcclxuICAgICAgICByZXR1cm4gaXNOYU4ocGFyc2VkKSA/IERhdGUubm93KCkgOiBwYXJzZWQ7XHJcbiAgICB9XHJcblxyXG4gICAgZnVuY3Rpb24gZXh0cmFjdFNsdWcodXJsKSB7XHJcbiAgICAgICAgY29uc3QgbWF0Y2ggPSB1cmwubWF0Y2gobmV3IFJlZ0V4cChgLyR7Y2ZnLm1hbmdhU3ViU3RyaW5nfS8oW14vXSspYCkpO1xyXG4gICAgICAgIHJldHVybiBtYXRjaCA/IG1hdGNoWzFdLnJlcGxhY2UoL1xcLyQvLCAnJykgOiBudWxsO1xyXG4gICAgfVxyXG5cclxuICAgIGZ1bmN0aW9uIHBhcnNlTWFuZ2FMaXN0KGRvYywgaXRlbVNlbGVjdG9yLCBsaW5rU2VsZWN0b3IpIHtcclxuICAgICAgICBjb25zdCBpdGVtcyA9IFtdO1xyXG4gICAgICAgIGNvbnN0IG1hbmdhSXRlbXMgPSBkb2MucXVlcnlTZWxlY3RvckFsbChpdGVtU2VsZWN0b3IpO1xyXG5cclxuICAgICAgICBmb3IgKGNvbnN0IGl0ZW0gb2YgbWFuZ2FJdGVtcykge1xyXG4gICAgICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgdGl0bGVMaW5rID0gaXRlbS5xdWVyeVNlbGVjdG9yKGxpbmtTZWxlY3Rvcik7XHJcbiAgICAgICAgICAgICAgICBpZiAoIXRpdGxlTGluaykgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICAgICAgY29uc3QgdGl0bGUgPSB0aXRsZUxpbmsudGV4dENvbnRlbnQudHJpbSgpO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgbWFuZ2FVcmwgPSB0aXRsZUxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJyk7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBzbHVnID0gZXh0cmFjdFNsdWcobWFuZ2FVcmwpO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFzbHVnKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgICAgICAvLyBMb29rIGZvciBpbWFnZSAtIHRyeSAuaXRlbS10aHVtYiBpbWcgZmlyc3QsIHRoZW4gZmFsbGJhY2sgdG8gYW55IGltZ1xyXG4gICAgICAgICAgICAgICAgbGV0IGltZyA9IGl0ZW0ucXVlcnlTZWxlY3RvcignLml0ZW0tdGh1bWIgaW1nLCAuYy1pbWFnZS1ob3ZlciBpbWcnKTtcclxuICAgICAgICAgICAgICAgIGlmICghaW1nKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgaW1nID0gaXRlbS5xdWVyeVNlbGVjdG9yKCdpbWcnKTtcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIGNvbnN0IGNvdmVyVXJsID0gaW1nID8gaW1hZ2VGcm9tRWxlbWVudChpbWcpIDogbnVsbDtcclxuXHJcbiAgICAgICAgICAgICAgICBpdGVtcy5wdXNoKHtcclxuICAgICAgICAgICAgICAgICAgICBpZDogc2x1ZyxcclxuICAgICAgICAgICAgICAgICAgICB0aXRsZSxcclxuICAgICAgICAgICAgICAgICAgICBjb3ZlclVybDogZml4VXJsKGNvdmVyVXJsLCBjZmcuYmFzZVVybCksXHJcbiAgICAgICAgICAgICAgICB9KTtcclxuICAgICAgICAgICAgfSBjYXRjaCB7IH1cclxuICAgICAgICB9XHJcbiAgICAgICAgcmV0dXJuIGl0ZW1zO1xyXG4gICAgfVxyXG5cclxuICAgIGZ1bmN0aW9uIGhhc05leHRQYWdlKGRvYykge1xyXG4gICAgICAgIHJldHVybiAhIWRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5uZXh0UGFnZSk7XHJcbiAgICB9XHJcblxyXG4gICAgLy8gPT09PT09PT09PSBSZXR1cm4gU291cmNlIEltcGxlbWVudGF0aW9uID09PT09PT09PT1cclxuICAgIHJldHVybiB7XHJcbiAgICAgICAgZ2V0VGFjaGl5b21pU291cmNlTmFtZXM6ICgpID0+IGNmZy50YWNoaXlvbWlOYW1lcy5sZW5ndGggPyBjZmcudGFjaGl5b21pTmFtZXMgOiBbY2ZnLm5hbWVdLFxyXG5cclxuICAgICAgICBnZXRJbWFnZUhlYWRlcnM6ICgpID0+ICh7XHJcbiAgICAgICAgICAgICdSZWZlcmVyJzogY2ZnLmJhc2VVcmwgKyAnLycsXHJcbiAgICAgICAgICAgICdVc2VyLUFnZW50JzogREVGQVVMVF9IRUFERVJTWydVc2VyLUFnZW50J10sXHJcbiAgICAgICAgfSksXHJcblxyXG4gICAgICAgIGFzeW5jIGdldFBvcHVsYXJNYW5nYShwYWdlKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHBhZ2VTdHIgPSBwYWdlID09PSAxID8gJycgOiBgcGFnZS8ke3BhZ2V9L2A7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS8ke2NmZy5tYW5nYVN1YlN0cmluZ30vJHtwYWdlU3RyfT9tX29yZGVyYnk9dmlld3NgO1xyXG4gICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICAgICBtYW5nYTogcGFyc2VNYW5nYUxpc3QoZG9jLCBzZWxlY3RvcnMubWFuZ2FJdGVtLCBzZWxlY3RvcnMubWFuZ2FMaW5rKSxcclxuICAgICAgICAgICAgICAgIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MpLFxyXG4gICAgICAgICAgICB9O1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIGdldExhdGVzdE1hbmdhKHBhZ2UpIHtcclxuICAgICAgICAgICAgY29uc3QgcGFnZVN0ciA9IHBhZ2UgPT09IDEgPyAnJyA6IGBwYWdlLyR7cGFnZX0vYDtcclxuICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7Y2ZnLmJhc2VVcmx9LyR7Y2ZnLm1hbmdhU3ViU3RyaW5nfS8ke3BhZ2VTdHJ9P21fb3JkZXJieT1sYXRlc3RgO1xyXG4gICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICAgICBtYW5nYTogcGFyc2VNYW5nYUxpc3QoZG9jLCBzZWxlY3RvcnMubWFuZ2FJdGVtLCBzZWxlY3RvcnMubWFuZ2FMaW5rKSxcclxuICAgICAgICAgICAgICAgIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MpLFxyXG4gICAgICAgICAgICB9O1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIHNlYXJjaE1hbmdhKHF1ZXJ5LCBwYWdlKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHBhZ2VTdHIgPSBwYWdlID09PSAxID8gJycgOiBgcGFnZS8ke3BhZ2V9L2A7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS8ke3BhZ2VTdHJ9P3M9JHtlbmNvZGVVUklDb21wb25lbnQocXVlcnkpfSZwb3N0X3R5cGU9d3AtbWFuZ2FgO1xyXG4gICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICAgICBtYW5nYTogcGFyc2VNYW5nYUxpc3QoZG9jLCBzZWxlY3RvcnMuc2VhcmNoSXRlbSwgc2VsZWN0b3JzLnNlYXJjaExpbmspLFxyXG4gICAgICAgICAgICAgICAgaGFzTmV4dFBhZ2U6IGhhc05leHRQYWdlKGRvYyksXHJcbiAgICAgICAgICAgIH07XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0TWFuZ2FEZXRhaWxzKG1hbmdhSWQpIHtcclxuICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7Y2ZnLmJhc2VVcmx9LyR7Y2ZnLm1hbmdhU3ViU3RyaW5nfS8ke21hbmdhSWR9L2A7XHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgLy8gVGl0bGVcclxuICAgICAgICAgICAgY29uc3QgdGl0bGVFbCA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5kZXRhaWxUaXRsZSk7XHJcbiAgICAgICAgICAgIGNvbnN0IHRpdGxlID0gdGl0bGVFbCA/IHRpdGxlRWwudGV4dENvbnRlbnQudHJpbSgpIDogbWFuZ2FJZDtcclxuXHJcbiAgICAgICAgICAgIC8vIFRodW1ibmFpbFxyXG4gICAgICAgICAgICBjb25zdCB0aHVtYkVsID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmRldGFpbENvdmVyKTtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gQ292ZXIgc2VsZWN0b3I6ICR7c2VsZWN0b3JzLmRldGFpbENvdmVyfWApO1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBDb3ZlciBlbGVtZW50IGZvdW5kOmAsICEhdGh1bWJFbCk7XHJcbiAgICAgICAgICAgIGlmICh0aHVtYkVsKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBDb3ZlciBlbGVtZW50IEhUTUw6YCwgdGh1bWJFbC5vdXRlckhUTUw/LnN1YnN0cmluZygwLCAyMDApKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICBjb25zdCByYXdUaHVtYiA9IHRodW1iRWwgPyBpbWFnZUZyb21FbGVtZW50KHRodW1iRWwpIDogbnVsbDtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gUmF3IHRodW1ibmFpbCBmcm9tIGltYWdlRnJvbUVsZW1lbnQ6YCwgcmF3VGh1bWIpO1xyXG4gICAgICAgICAgICBjb25zdCB0aHVtYm5haWwgPSByYXdUaHVtYiA/IGZpeFVybChyYXdUaHVtYiwgY2ZnLmJhc2VVcmwpIDogbnVsbDtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gRmluYWwgdGh1bWJuYWlsIFVSTDpgLCB0aHVtYm5haWwpO1xyXG5cclxuICAgICAgICAgICAgLy8gRGVzY3JpcHRpb25cclxuICAgICAgICAgICAgY29uc3QgZGVzY0VsID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmRldGFpbERlc2NyaXB0aW9uKTtcclxuICAgICAgICAgICAgbGV0IGRlc2NyaXB0aW9uID0gJyc7XHJcbiAgICAgICAgICAgIGlmIChkZXNjRWwpIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHBhcmFncmFwaHMgPSBkZXNjRWwucXVlcnlTZWxlY3RvckFsbCgncCcpO1xyXG4gICAgICAgICAgICAgICAgaWYgKHBhcmFncmFwaHMubGVuZ3RoID4gMCkge1xyXG4gICAgICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uID0gQXJyYXkuZnJvbShwYXJhZ3JhcGhzKS5tYXAocCA9PiBwLnRleHRDb250ZW50LnRyaW0oKSkuam9pbignXFxuXFxuJyk7XHJcbiAgICAgICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uID0gZGVzY0VsLnRleHRDb250ZW50LnRyaW0oKTtcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgLy8gQXV0aG9yXHJcbiAgICAgICAgICAgIGNvbnN0IGF1dGhvckVsID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmRldGFpbEF1dGhvcik7XHJcbiAgICAgICAgICAgIGNvbnN0IGF1dGhvciA9IGF1dGhvckVsID8gYXV0aG9yRWwudGV4dENvbnRlbnQudHJpbSgpIDogbnVsbDtcclxuXHJcbiAgICAgICAgICAgIC8vIEFydGlzdFxyXG4gICAgICAgICAgICBjb25zdCBhcnRpc3RFbCA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5kZXRhaWxBcnRpc3QpO1xyXG4gICAgICAgICAgICBjb25zdCBhcnRpc3QgPSBhcnRpc3RFbCA/IGFydGlzdEVsLnRleHRDb250ZW50LnRyaW0oKSA6IG51bGw7XHJcblxyXG4gICAgICAgICAgICAvLyBTdGF0dXNcclxuICAgICAgICAgICAgY29uc3Qgc3RhdHVzRWwgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuZGV0YWlsU3RhdHVzKTtcclxuICAgICAgICAgICAgY29uc3Qgc3RhdHVzID0gc3RhdHVzRWwgPyBwYXJzZVN0YXR1cyhzdGF0dXNFbC50ZXh0Q29udGVudCkgOiAndW5rbm93bic7XHJcblxyXG4gICAgICAgICAgICAvLyBHZW5yZXNcclxuICAgICAgICAgICAgY29uc3QgZ2VucmVFbHMgPSBkb2MucXVlcnlTZWxlY3RvckFsbChzZWxlY3RvcnMuZGV0YWlsR2VucmVzKTtcclxuICAgICAgICAgICAgY29uc3QgZ2VucmVzID0gQXJyYXkuZnJvbShnZW5yZUVscykubWFwKGVsID0+IGVsLnRleHRDb250ZW50LnRyaW0oKSk7XHJcblxyXG4gICAgICAgICAgICAvLyBBbHQgdGl0bGVzIC0gZmluZCB1c2luZyBjdXN0b20gbG9naWMgc2luY2UgOmNvbnRhaW5zKCkgaXMgbm90IHZhbGlkIENTU1xyXG4gICAgICAgICAgICBsZXQgYWx0VGl0bGVzID0gW107XHJcbiAgICAgICAgICAgIGNvbnN0IHBvc3RDb250ZW50SXRlbXMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnLnBvc3QtY29udGVudF9pdGVtJyk7XHJcbiAgICAgICAgICAgIGZvciAoY29uc3QgaXRlbSBvZiBwb3N0Q29udGVudEl0ZW1zKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBoZWFkaW5nID0gaXRlbS5xdWVyeVNlbGVjdG9yKCcuc3VtbWFyeS1oZWFkaW5nLCBoNScpO1xyXG4gICAgICAgICAgICAgICAgaWYgKGhlYWRpbmcgJiYgaGVhZGluZy50ZXh0Q29udGVudC50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKCdhbHQnKSkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IGNvbnRlbnQgPSBpdGVtLnF1ZXJ5U2VsZWN0b3IoJy5zdW1tYXJ5LWNvbnRlbnQnKTtcclxuICAgICAgICAgICAgICAgICAgICBpZiAoY29udGVudCkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBhbHRUaXRsZXMgPSBbY29udGVudC50ZXh0Q29udGVudC50cmltKCldO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBicmVhaztcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICAgICBpZDogbWFuZ2FJZCxcclxuICAgICAgICAgICAgICAgIHRpdGxlLFxyXG4gICAgICAgICAgICAgICAgY292ZXJVcmw6IHRodW1ibmFpbCxcclxuICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uLFxyXG4gICAgICAgICAgICAgICAgYXV0aG9yLFxyXG4gICAgICAgICAgICAgICAgYXJ0aXN0LFxyXG4gICAgICAgICAgICAgICAgc3RhdHVzLFxyXG4gICAgICAgICAgICAgICAgZ2VucmVzLFxyXG4gICAgICAgICAgICAgICAgYWx0VGl0bGVzLFxyXG4gICAgICAgICAgICAgICAgdXJsLFxyXG4gICAgICAgICAgICB9O1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIGdldENoYXB0ZXJMaXN0KG1hbmdhSWQpIHtcclxuICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7Y2ZnLmJhc2VVcmx9LyR7Y2ZnLm1hbmdhU3ViU3RyaW5nfS8ke21hbmdhSWR9L2A7XHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgLy8gQ2hlY2sgZm9yIEFKQVggY2hhcHRlciBsb2FkaW5nXHJcbiAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJzSG9sZGVyID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmNoYXB0ZXJzSG9sZGVyKTtcclxuICAgICAgICAgICAgbGV0IGNoYXB0ZXJFbGVtZW50cyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9ycy5jaGFwdGVySXRlbSk7XHJcblxyXG4gICAgICAgICAgICAvLyBJZiBubyBjaGFwdGVycyBmb3VuZCwgdHJ5IEFKQVggZW5kcG9pbnRcclxuICAgICAgICAgICAgaWYgKGNoYXB0ZXJFbGVtZW50cy5sZW5ndGggPT09IDAgJiYgY2hhcHRlcnNIb2xkZXIpIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IG1hbmdhSWRBdHRyID0gY2hhcHRlcnNIb2xkZXIuZ2V0QXR0cmlidXRlKCdkYXRhLWlkJyk7XHJcblxyXG4gICAgICAgICAgICAgICAgLy8gVHJ5IG5ldyBBSkFYIGVuZHBvaW50IGZpcnN0XHJcbiAgICAgICAgICAgICAgICBpZiAoY2ZnLnVzZU5ld0NoYXB0ZXJFbmRwb2ludCkge1xyXG4gICAgICAgICAgICAgICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGFqYXhVcmwgPSBgJHtjZmcuYmFzZVVybH0vJHtjZmcubWFuZ2FTdWJTdHJpbmd9LyR7bWFuZ2FJZH0vYWpheC9jaGFwdGVycy9gO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBhamF4SHRtbCA9IGF3YWl0IHBvc3RSZXF1ZXN0KGFqYXhVcmwsICcnKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgYWpheERvYyA9IHBhcnNlSFRNTERvYyhhamF4SHRtbCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJFbGVtZW50cyA9IGFqYXhEb2MucXVlcnlTZWxlY3RvckFsbChzZWxlY3RvcnMuY2hhcHRlckl0ZW0pO1xyXG4gICAgICAgICAgICAgICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc29sZS53YXJuKGBbJHtjZmcubmFtZX1dIE5ldyBjaGFwdGVyIGVuZHBvaW50IGZhaWxlZDpgLCBlLm1lc3NhZ2UpO1xyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgICAgICAvLyBGYWxsIGJhY2sgdG8gb2xkIGFkbWluLWFqYXgucGhwIGVuZHBvaW50XHJcbiAgICAgICAgICAgICAgICBpZiAoY2hhcHRlckVsZW1lbnRzLmxlbmd0aCA9PT0gMCAmJiBtYW5nYUlkQXR0cikge1xyXG4gICAgICAgICAgICAgICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGZvcm1EYXRhID0gYGFjdGlvbj0ke2NmZy5jaGFwdGVyQWpheEFjdGlvbn0mJHtjZmcuY2hhcHRlckZvcm1QYXJhbX09JHttYW5nYUlkQXR0cn1gO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBhamF4VXJsID0gYCR7Y2ZnLmJhc2VVcmx9L3dwLWFkbWluL2FkbWluLWFqYXgucGhwYDtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgYWpheEh0bWwgPSBhd2FpdCBwb3N0UmVxdWVzdChhamF4VXJsLCBmb3JtRGF0YSk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGFqYXhEb2MgPSBwYXJzZUhUTUxEb2MoYWpheEh0bWwpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjaGFwdGVyRWxlbWVudHMgPSBhamF4RG9jLnF1ZXJ5U2VsZWN0b3JBbGwoc2VsZWN0b3JzLmNoYXB0ZXJJdGVtKTtcclxuICAgICAgICAgICAgICAgICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnNvbGUud2FybihgWyR7Y2ZnLm5hbWV9XSBPbGQgY2hhcHRlciBlbmRwb2ludCBmYWlsZWQ6YCwgZS5tZXNzYWdlKTtcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJzID0gW107XHJcblxyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGVsZW1lbnQgb2YgY2hhcHRlckVsZW1lbnRzKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBsaW5rRWwgPSBlbGVtZW50LnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmNoYXB0ZXJMaW5rKTtcclxuICAgICAgICAgICAgICAgIGlmICghbGlua0VsKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgICAgICBjb25zdCBjaGFwdGVyVXJsID0gbGlua0VsLmdldEF0dHJpYnV0ZSgnaHJlZicpO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgY2hhcHRlck5hbWUgPSBsaW5rRWwudGV4dENvbnRlbnQudHJpbSgpO1xyXG5cclxuICAgICAgICAgICAgICAgIC8vIEV4dHJhY3QgY2hhcHRlciBzbHVnIGZyb20gVVJMXHJcbiAgICAgICAgICAgICAgICBjb25zdCBjaGFwdGVyTWF0Y2ggPSBjaGFwdGVyVXJsLm1hdGNoKC9cXC8oW15cXC9dKylcXC8/JC8pO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFjaGFwdGVyTWF0Y2gpIGNvbnRpbnVlO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgY2hhcHRlclNsdWcgPSBjaGFwdGVyTWF0Y2hbMV07XHJcblxyXG4gICAgICAgICAgICAgICAgLy8gUGFyc2UgY2hhcHRlciBudW1iZXIgLSB0cnkgbXVsdGlwbGUgcGF0dGVybnNcclxuICAgICAgICAgICAgICAgIGxldCBjaGFwdGVyTnVtYmVyID0gMDtcclxuXHJcbiAgICAgICAgICAgICAgICAvLyBQYXR0ZXJuIDE6IFwiY2hhcHRlciBYXCIgb3IgXCJjaC4gWFwiIG9yIFwiY2ggWFwiXHJcbiAgICAgICAgICAgICAgICBsZXQgbnVtTWF0Y2ggPSBjaGFwdGVyTmFtZS5tYXRjaCgvKD86Y2hhcHRlcnxjaFxcLj8pWy0gXT8oXFxkKyg/OlxcLlxcZCspPykvaSk7XHJcbiAgICAgICAgICAgICAgICBpZiAobnVtTWF0Y2gpIHtcclxuICAgICAgICAgICAgICAgICAgICBjaGFwdGVyTnVtYmVyID0gcGFyc2VGbG9hdChudW1NYXRjaFsxXSk7XHJcbiAgICAgICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgICAgICAgIC8vIFBhdHRlcm4gMjogVHJ5IGV4dHJhY3RpbmcgbnVtYmVyIGZyb20gVVJMIHNsdWcgKGUuZy4sIFwiY2hhcHRlci0yMThcIilcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBzbHVnTnVtTWF0Y2ggPSBjaGFwdGVyU2x1Zy5tYXRjaCgvKD86Y2hhcHRlcnxjaHxlcHxlcGlzb2RlKVstIF0/KFxcZCsoPzpcXC5cXGQrKT8pL2kpO1xyXG4gICAgICAgICAgICAgICAgICAgIGlmIChzbHVnTnVtTWF0Y2gpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY2hhcHRlck51bWJlciA9IHBhcnNlRmxvYXQoc2x1Z051bU1hdGNoWzFdKTtcclxuICAgICAgICAgICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAvLyBQYXR0ZXJuIDM6IEp1c3QgZmluZCBhbnkgbnVtYmVyIGluIHRoZSBuYW1lXHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGFueU51bU1hdGNoID0gY2hhcHRlck5hbWUubWF0Y2goLyhcXGQrKD86XFwuXFxkKyk/KS8pO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBpZiAoYW55TnVtTWF0Y2gpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJOdW1iZXIgPSBwYXJzZUZsb2F0KGFueU51bU1hdGNoWzFdKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgICAgICAvLyBQYXJzZSBkYXRlXHJcbiAgICAgICAgICAgICAgICBjb25zdCBkYXRlRWwgPSBlbGVtZW50LnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmNoYXB0ZXJEYXRlKTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IGRhdGVUZXh0ID0gZGF0ZUVsID8gZGF0ZUVsLnRleHRDb250ZW50LnRyaW0oKSA6IG51bGw7XHJcbiAgICAgICAgICAgICAgICBjb25zdCB1cGxvYWREYXRlID0gZGF0ZVRleHQgPyBwYXJzZUNoYXB0ZXJEYXRlKGRhdGVUZXh0KSA6IERhdGUubm93KCk7XHJcblxyXG4gICAgICAgICAgICAgICAgY2hhcHRlcnMucHVzaCh7XHJcbiAgICAgICAgICAgICAgICAgICAgaWQ6IGAke21hbmdhSWR9LyR7Y2hhcHRlclNsdWd9YCxcclxuICAgICAgICAgICAgICAgICAgICBuYW1lOiBjaGFwdGVyTmFtZSxcclxuICAgICAgICAgICAgICAgICAgICBjaGFwdGVyTnVtYmVyLFxyXG4gICAgICAgICAgICAgICAgICAgIHVwbG9hZERhdGUsXHJcbiAgICAgICAgICAgICAgICB9KTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgLy8gU29ydCBjaGFwdGVycyBieSBudW1iZXIgZGVzY2VuZGluZ1xyXG4gICAgICAgICAgICBjaGFwdGVycy5zb3J0KChhLCBiKSA9PiBiLmNoYXB0ZXJOdW1iZXIgLSBhLmNoYXB0ZXJOdW1iZXIpO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIGNoYXB0ZXJzO1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIGdldENoYXB0ZXJQYWdlcyhjaGFwdGVySWQpIHtcclxuICAgICAgICAgICAgLy8gY2hhcHRlcklkIGZvcm1hdDogXCJtYW5nYS1zbHVnL2NoYXB0ZXItc2x1Z1wiXHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS8ke2NmZy5tYW5nYVN1YlN0cmluZ30vJHtjaGFwdGVySWR9Lz9zdHlsZT1saXN0YDtcclxuICAgICAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBwYWdlcyA9IFtdO1xyXG4gICAgICAgICAgICBjb25zdCBwYWdlRWxlbWVudHMgPSBkb2MucXVlcnlTZWxlY3RvckFsbChzZWxlY3RvcnMucGFnZUJyZWFrKTtcclxuXHJcbiAgICAgICAgICAgIGZvciAoY29uc3QgaW1nIG9mIHBhZ2VFbGVtZW50cykge1xyXG4gICAgICAgICAgICAgICAgY29uc3Qgc3JjID0gaW1hZ2VGcm9tRWxlbWVudChpbWcpO1xyXG4gICAgICAgICAgICAgICAgaWYgKHNyYyAmJiAhc3JjLmluY2x1ZGVzKCdsb2dvJykgJiYgIXNyYy5pbmNsdWRlcygnaWNvbicpICYmICFzcmMuaW5jbHVkZXMoJ2F2YXRhcicpKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgcGFnZXMucHVzaChzcmMudHJpbSgpKTtcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHBhZ2VzO1xyXG4gICAgICAgIH0sXHJcbiAgICB9O1xyXG59XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHsgY3JlYXRlTWFkYXJhU291cmNlLCBERUZBVUxUX1NFTEVDVE9SUywgREVGQVVMVF9IRUFERVJTIH07XHJcbiIsICIvKipcclxuICogQWxsUG9ybkNvbWljIEV4dGVuc2lvbiBmb3IgTWFuZ3lvbWlcclxuICogVXNlcyBNYWRhcmEgV29yZFByZXNzIFRoZW1lXHJcbiAqL1xyXG5cclxuY29uc3QgeyBjcmVhdGVNYWRhcmFTb3VyY2UgfSA9IHJlcXVpcmUoJy4uLy4uL2xpYi90aGVtZXMvTWFkYXJhL01hZGFyYUJhc2UnKTtcclxuXHJcbm1vZHVsZS5leHBvcnRzID0gY3JlYXRlTWFkYXJhU291cmNlKHtcclxuICAgIGJhc2VVcmw6ICdodHRwczovL2FsbHBvcm5jb21pYy5jb20nLFxyXG4gICAgbmFtZTogJ0FsbFBvcm5Db21pYycsXHJcbiAgICBpZDogJ2FsbHBvcm5jb21pYycsXHJcblxyXG4gICAgLy8gQ3VzdG9tIHBhdGggLSB1c2VzIFwicG9ybmNvbWljXCIgaW5zdGVhZCBvZiBcIm1hbmdhXCJcclxuICAgIG1hbmdhU3ViU3RyaW5nOiAncG9ybmNvbWljJyxcclxuXHJcbiAgICAvLyBSYXRlIGxpbWl0aW5nXHJcbiAgICByYXRlTGltaXQ6IDUwMCxcclxuXHJcbiAgICB0YWNoaXlvbWlOYW1lczogWydBbGxQb3JuQ29taWMnXSxcclxufSk7XHJcbiJdLAogICJtYXBwaW5ncyI6ICI7Ozs7OztBQUFBO0FBQUEsMkJBQUFBLFVBQUFDLFNBQUE7QUFlQSxhQUFTLE1BQU0sSUFBSTtBQUNmLGFBQU8sSUFBSSxRQUFRLGFBQVcsV0FBVyxTQUFTLEVBQUUsQ0FBQztBQUFBLElBQ3pEO0FBUUEsYUFBUyxjQUFjLE1BQU07QUFDekIsYUFBTyxLQUFLLFVBQVUsS0FBSyxFQUN0QixRQUFRLG9CQUFvQixFQUFFLEVBQzlCLFFBQVEsU0FBUyxHQUFHO0FBQUEsSUFDN0I7QUFRQSxhQUFTLGFBQWEsTUFBTTtBQUN4QixZQUFNLGtCQUFrQixPQUFPLGNBQWMsY0FBYyxZQUFZO0FBQ3ZFLFVBQUksaUJBQWlCO0FBQ2pCLGVBQU8sZ0JBQWdCLElBQUk7QUFBQSxNQUMvQjtBQUVBLFlBQU0sU0FBUyxJQUFJLFVBQVU7QUFDN0IsYUFBTyxPQUFPLGdCQUFnQixNQUFNLFdBQVc7QUFBQSxJQUNuRDtBQVFBLGFBQVMsT0FBTyxLQUFLLFNBQVM7QUFDMUIsVUFBSSxDQUFDO0FBQUssZUFBTztBQUNqQixVQUFJLElBQUksV0FBVyxJQUFJO0FBQUcsZUFBTyxXQUFXO0FBQzVDLFVBQUksSUFBSSxXQUFXLEdBQUc7QUFBRyxlQUFPLFVBQVU7QUFDMUMsYUFBTztBQUFBLElBQ1g7QUFTQSxRQUFNLGtCQUFrQjtBQUFBLE1BQ3BCO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLElBQ0o7QUFPQSxhQUFTLFFBQVEsS0FBSztBQUNsQixZQUFNLFFBQVEsSUFBSSxZQUFZO0FBQzlCLGFBQU8sZ0JBQWdCLEtBQUssYUFBVyxNQUFNLFNBQVMsT0FBTyxDQUFDO0FBQUEsSUFDbEU7QUFLQSxRQUFNLHNCQUFzQjtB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UyxNQUFNLEtBQUssQ0FBQyxJQUFJLFNBQVMsTUFBTSxLQUFLLENBQUMsSUFBSSxTQUFTLFFBQVEsR0FBRztBQUNsRixvQkFBTSxLQUFLLElBQUksS0FBSyxDQUFDO0FBQUEsWUFDekI7QUFBQSxVQUNKO0FBRUEsaUJBQU87QUFBQSxRQUNYO0FBQUEsTUFDSjtBQUFBLElBQ0o7QUFFQSxJQUFBRCxRQUFPLFVBQVUsRUFBRSxvQkFBQUMscUJBQW9CLG1CQUFtQixnQkFBZ0I7QUFBQTtBQUFBOzs7QUM5akIxRSxJQUFNLEVBQUUsbUJBQW1CLElBQUk7QUFFL0IsT0FBTyxVQUFVLG1CQUFtQjtBQUFBLEVBQ2hDLFNBQVM7QUFBQSxFQUNULE1BQU07QUFBQSxFQUNOLElBQUk7QUFBQTtBQUFBLEVBR0osZ0JBQWdCO0FBQUE7QUFBQSxFQUdoQixXQUFXO0FBQUEsRUFFWCxnQkFBZ0IsQ0FBQyxjQUFjO0FBQ25DLENBQUM7IiwKICAibmFtZXMiOiBbImV4cG9ydHMiLCAibW9kdWxlIiwgImV4cG9ydHMiLCAibW9kdWxlIiwgImNyZWF0ZU1hZGFyYVNvdXJjZSJdCn0K
