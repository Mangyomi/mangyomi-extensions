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

// sources/anisascans/source.js
var { createMadaraSource } = require_MadaraBase();
module.exports = createMadaraSource({
  baseUrl: "https://anisascans.in",
  name: "Anisa Scans",
  id: "anisascans",
  // Don't use AJAX for manga list
  useLoadMoreRequest: false,
  // Use new chapter endpoint
  useNewChapterEndpoint: true,
  // Rate limiting
  rateLimit: 500,
  tachiyomiNames: ["Anisa Scans", "AnisaScans"]
});
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZS5qcyIsICIuLi8uLi9saWIvdGhlbWVzL01hZGFyYS9NYWRhcmFCYXNlLmpzIiwgIi4uLy4uL3NvdXJjZXMvYW5pc2FzY2Fucy9zb3VyY2UuanMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbIi8qKlxyXG4gKiBAZmlsZW92ZXJ2aWV3IENvcmUgdXRpbGl0aWVzIHNoYXJlZCBhY3Jvc3MgYWxsIGV4dGVuc2lvbnMuXHJcbiAqIFRoZXNlIGFyZSB0cnVseSBjb21tb24gaGVscGVycyAtIE5PVCB0aGUgbWFpbiBleHRlbnNpb24gbG9naWMuXHJcbiAqIEVhY2ggZXh0ZW5zaW9uIGltcGxlbWVudHMgaXRzIG93biBtZXRob2RzLCBpbXBvcnRpbmcgdXRpbGl0aWVzIGFzIG5lZWRlZC5cclxuICovXHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gVXRpbGl0eSBGdW5jdGlvbnMgKGNhbiBiZSBpbXBvcnRlZCBieSBleHRlbnNpb25zKVxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBEZWxheSBleGVjdXRpb24gZm9yIHNwZWNpZmllZCBtaWxsaXNlY29uZHMuXHJcbiAqIEBwYXJhbSB7bnVtYmVyfSBtcyAtIE1pbGxpc2Vjb25kcyB0byB3YWl0XHJcbiAqIEByZXR1cm5zIHtQcm9taXNlPHZvaWQ+fVxyXG4gKi9cclxuZnVuY3Rpb24gZGVsYXkobXMpIHtcclxuICAgIHJldHVybiBuZXcgUHJvbWlzZShyZXNvbHZlID0+IHNldFRpbWVvdXQocmVzb2x2ZSwgbXMpKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIE5vcm1hbGl6ZSBkaWFjcml0aWNzIGluIHNsdWdzIChcdTAwRTRcdTIxOTJhLCBcdTAwRjZcdTIxOTJvLCBcdTAwRkNcdTIxOTJ1LCBldGMuKVxyXG4gKiBGaXhlcyBicm9rZW4gc2x1Z3Mgd2hlcmUgc3BlY2lhbCBjaGFyYWN0ZXJzIGFyZSBzdHJpcHBlZCBpbnN0ZWFkIG9mIG5vcm1hbGl6ZWQuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSBzbHVnIC0gUmF3IHNsdWdcclxuICogQHJldHVybnMge3N0cmluZ30gLSBOb3JtYWxpemVkIHNsdWdcclxuICovXHJcbmZ1bmN0aW9uIG5vcm1hbGl6ZVNsdWcoc2x1Zykge1xyXG4gICAgcmV0dXJuIHNsdWcubm9ybWFsaXplKCdORkQnKVxyXG4gICAgICAgIC5yZXBsYWNlKC9bXFx1MDMwMC1cXHUwMzZmXS9nLCAnJykgLy8gUmVtb3ZlIGRpYWNyaXRpY2FsIG1hcmtzXHJcbiAgICAgICAgLnJlcGxhY2UoL1tcdTIwMTRcdTIwMTNdL2csICctJyk7IC8vIEhhbmRsZSBlbS1kYXNoL2VuLWRhc2hcclxufVxyXG5cclxuLyoqXHJcbiAqIFBhcnNlIEhUTUwgc3RyaW5nIGludG8gYSBET00gZG9jdW1lbnQuXHJcbiAqIFVzZXMgc2FuZGJveC1wcm92aWRlZCBwYXJzZUhUTUwgb3IgZmFsbHMgYmFjayB0byBET01QYXJzZXIuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSBodG1sIC0gSFRNTCBzdHJpbmcgdG8gcGFyc2VcclxuICogQHJldHVybnMge0RvY3VtZW50fVxyXG4gKi9cclxuZnVuY3Rpb24gcGFyc2VIVE1MRG9jKGh0bWwpIHtcclxuICAgIGNvbnN0IGdsb2JhbFBhcnNlSFRNTCA9IHR5cGVvZiBwYXJzZUhUTUwgIT09ICd1bmRlZmluZWQnID8gcGFyc2VIVE1MIDogbnVsbDtcclxuICAgIGlmIChnbG9iYWxQYXJzZUhUTUwpIHtcclxuICAgICAgICByZXR1cm4gZ2xvYmFsUGFyc2VIVE1MKGh0bWwpO1xyXG4gICAgfVxyXG4gICAgLy8gRmFsbGJhY2sgZm9yIG5vbi1zYW5kYm94ZWQgZW52aXJvbm1lbnRzIChkZXZlbG9wbWVudClcclxuICAgIGNvbnN0IHBhcnNlciA9IG5ldyBET01QYXJzZXIoKTtcclxuICAgIHJldHVybiBwYXJzZXIucGFyc2VGcm9tU3RyaW5nKGh0bWwsICd0ZXh0L2h0bWwnKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIEZpeCBwcm90b2NvbC1yZWxhdGl2ZSBvciByZWxhdGl2ZSBVUkxzLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gdXJsIC0gVVJMIHRvIGZpeFxyXG4gKiBAcGFyYW0ge3N0cmluZ30gYmFzZVVybCAtIEJhc2UgVVJMIGZvciByZWxhdGl2ZSBwYXRoc1xyXG4gKiBAcmV0dXJucyB7c3RyaW5nfVxyXG4gKi9cclxuZnVuY3Rpb24gZml4VXJsKHVybCwgYmFzZVVybCkge1xyXG4gICAgaWYgKCF1cmwpIHJldHVybiAnJztcclxuICAgIGlmICh1cmwuc3RhcnRzV2l0aCgnLy8nKSkgcmV0dXJuICdodHRwczonICsgdXJsO1xyXG4gICAgaWYgKHVybC5zdGFydHNXaXRoKCcvJykpIHJldHVybiBiYXNlVXJsICsgdXJsO1xyXG4gICAgcmV0dXJuIHVybDtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIEFkIEZpbHRlcmluZyBQYXR0ZXJuc1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBDb21tb24gYWQgbmV0d29yayBVUkwgcGF0dGVybnMgdG8gZmlsdGVyIG91dC5cclxuICovXHJcbmNvbnN0IEFEX1VSTF9QQVRURVJOUyA9IFtcclxuICAgICdkb3VibGVjbGljaycsXHJcbiAgICAnZ29vZ2xlc3luZGljYXRpb24nLFxyXG4gICAgJ2Fkc2VydmljZScsXHJcbiAgICAnYW1hem9uLWFkc3lzdGVtJyxcclxuICAgICdhZHMuJyxcclxuICAgICdiYW5uZXInLFxyXG4gICAgJ3NvdWxtYXRlJyxcclxuICAgICd3ZWJub3ZlbCcsXHJcbiAgICAnZGF0aW5nJyxcclxuICAgICdiZXR0aW5nJyxcclxuICAgICdjYXNpbm8nLFxyXG5dO1xyXG5cclxuLyoqXHJcbiAqIENoZWNrIGlmIFVSTCBpcyBsaWtlbHkgYW4gYWQuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSB1cmwgLSBVUkwgdG8gY2hlY2tcclxuICogQHJldHVybnMge2Jvb2xlYW59XHJcbiAqL1xyXG5mdW5jdGlvbiBpc0FkVXJsKHVybCkge1xyXG4gICAgY29uc3QgbG93ZXIgPSB1cmwudG9Mb3dlckNhc2UoKTtcclxuICAgIHJldHVybiBBRF9VUkxfUEFUVEVSTlMuc29tZShwYXR0ZXJuID0+IGxvd2VyLmluY2x1ZGVzKHBhdHRlcm4pKTtcclxufVxyXG5cclxuLyoqXHJcbiAqIENvbW1vbiBhZC1yZWxhdGVkIEhUTUwgY29udGVudCBwYXR0ZXJucy5cclxuICovXHJcbmNvbnN0IEFEX0NPTlRFTlRfUEFUVEVSTlMgPSBbXHJcbiAgICAnYWR2ZXJ0aXNlbWVudCcsXHJcbiAgICAnc3BvbnNvcicsXHJcbiAgICAncHJvbW90ZWQnLFxyXG4gICAgJ3NvdWxtYXRlJyxcclxuICAgICdkYXRpbmcnLFxyXG5dO1xyXG5cclxuLyoqXHJcbiAqIENoZWNrIGlmIGVsZW1lbnQgaXMgbGlrZWx5IGFuIGFkIGJhc2VkIG9uIGNvbnRlbnQvY2xhc3MuXHJcbiAqIEBwYXJhbSB7RWxlbWVudH0gZWwgLSBFbGVtZW50IHRvIGNoZWNrXHJcbiAqIEByZXR1cm5zIHtib29sZWFufVxyXG4gKi9cclxuZnVuY3Rpb24gaXNBZEVsZW1lbnQoZWwpIHtcclxuICAgIGNvbnN0IGh0bWwgPSBlbC5pbm5lckhUTUw/LnRvTG93ZXJDYXNlKCkgfHwgJyc7XHJcbiAgICBjb25zdCBjbGFzc05hbWUgPSBlbC5jbGFzc05hbWU/LnRvTG93ZXJDYXNlKCkgfHwgJyc7XHJcblxyXG4gICAgaWYgKGNsYXNzTmFtZS5pbmNsdWRlcygnYWQnKSkgcmV0dXJuIHRydWU7XHJcbiAgICByZXR1cm4gQURfQ09OVEVOVF9QQVRURVJOUy5zb21lKHBhdHRlcm4gPT4gaHRtbC5pbmNsdWRlcyhwYXR0ZXJuKSk7XHJcbn1cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBSYXRlIExpbWl0aW5nXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIENyZWF0ZSBhIHJhdGUgbGltaXRlciBmb3IgYSBzb3VyY2UuXHJcbiAqIEBwYXJhbSB7bnVtYmVyfSBtaW5JbnRlcnZhbCAtIE1pbmltdW0gbWlsbGlzZWNvbmRzIGJldHdlZW4gcmVxdWVzdHNcclxuICogQHJldHVybnMge3t3YWl0OiAoKSA9PiBQcm9taXNlPHZvaWQ+fX1cclxuICovXHJcbmZ1bmN0aW9uIGNyZWF0ZVJhdGVMaW1pdGVyKG1pbkludGVydmFsID0gNjAwKSB7XHJcbiAgICBsZXQgbGFzdFJlcXVlc3RUaW1lID0gMDtcclxuXHJcbiAgICByZXR1cm4ge1xyXG4gICAgICAgIGFzeW5jIHdhaXQoKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XHJcbiAgICAgICAgICAgIGNvbnN0IHRpbWVTaW5jZUxhc3QgPSBub3cgLSBsYXN0UmVxdWVzdFRpbWU7XHJcbiAgICAgICAgICAgIGlmICh0aW1lU2luY2VMYXN0IDwgbWluSW50ZXJ2YWwpIHtcclxuICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KG1pbkludGVydmFsIC0gdGltZVNpbmNlTGFzdCk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgbGFzdFJlcXVlc3RUaW1lID0gRGF0ZS5ub3coKTtcclxuICAgICAgICB9XHJcbiAgICB9O1xyXG59XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gRXhwb3J0c1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbm1vZHVsZS5leHBvcnRzID0ge1xyXG4gICAgLy8gVXRpbGl0aWVzXHJcbiAgICBkZWxheSxcclxuICAgIG5vcm1hbGl6ZVNsdWcsXHJcbiAgICBwYXJzZUhUTUxEb2MsXHJcbiAgICBmaXhVcmwsXHJcblxyXG4gICAgLy8gQWQgZmlsdGVyaW5nXHJcbiAgICBBRF9VUkxfUEFUVEVSTlMsXHJcbiAgICBBRF9DT05URU5UX1BBVFRFUk5TLFxyXG4gICAgaXNBZFVybCxcclxuICAgIGlzQWRFbGVtZW50LFxyXG5cclxuICAgIC8vIFJhdGUgbGltaXRpbmdcclxuICAgIGNyZWF0ZVJhdGVMaW1pdGVyLFxyXG59O1xyXG4iLCAiLyoqXHJcbiAqIEBmaWxlb3ZlcnZpZXcgTWFkYXJhIFRoZW1lIEZhY3RvcnlcclxuICogQ3JlYXRlcyBhIGNvbXBsZXRlIHNvdXJjZSBpbXBsZW1lbnRhdGlvbiBmcm9tIGEgc2ltcGxlIGNvbmZpZy5cclxuICogTWFkYXJhIGlzIGEgcG9wdWxhciBXb3JkUHJlc3MgdGhlbWUgdXNlZCBieSBtYW55IG1hbmdhIHNpdGVzLlxyXG4gKiBcclxuICogVXNhZ2U6XHJcbiAqICAgY29uc3QgY29uZmlnID0geyBiYXNlVXJsOiAnaHR0cHM6Ly9tYW5odWF1cy5vcmcnLCBuYW1lOiAnTWFuaHVhVVMnLCAuLi4gfTtcclxuICogICBtb2R1bGUuZXhwb3J0cyA9IGNyZWF0ZU1hZGFyYVNvdXJjZShjb25maWcpO1xyXG4gKi9cclxuXHJcbmNvbnN0IHsgZGVsYXksIHBhcnNlSFRNTERvYywgZml4VXJsLCBjcmVhdGVSYXRlTGltaXRlciB9ID0gcmVxdWlyZSgnLi4vLi4vY29yZS9CYXNlU291cmNlJyk7XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gRGVmYXVsdCBDb25maWd1cmF0aW9uXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuY29uc3QgREVGQVVMVF9DT05GSUcgPSB7XHJcbiAgICAvLyBSZXF1aXJlZCAtIG11c3QgYmUgb3ZlcnJpZGRlblxyXG4gICAgYmFzZVVybDogJycsXHJcbiAgICBuYW1lOiAnTWFkYXJhJyxcclxuICAgIGlkOiAnbWFkYXJhJyxcclxuXHJcbiAgICAvLyBSYXRlIGxpbWl0aW5nXHJcbiAgICByYXRlTGltaXQ6IDMwMCxcclxuXHJcbiAgICAvLyBQYXRoIGNvbmZpZ3VyYXRpb25zXHJcbiAgICBtYW5nYVN1YlN0cmluZzogJ21hbmdhJyxcclxuXHJcbiAgICAvLyBEYXRlIGZvcm1hdCBwYXR0ZXJuIChmb3IgcGFyc2luZyBkYXRlcylcclxuICAgIGRhdGVGb3JtYXQ6ICdNTU1NIGRkLCB5eXl5JyxcclxuXHJcbiAgICAvLyBXaGV0aGVyIHRvIHVzZSBuZXcgY2hhcHRlciBBSkFYIGVuZHBvaW50XHJcbiAgICB1c2VOZXdDaGFwdGVyRW5kcG9pbnQ6IHRydWUsXHJcblxyXG4gICAgLy8gQ3VzdG9tIEFKQVggYWN0aW9uIGZvciBjaGFwdGVyIGxpc3QgKHNvbWUgc2l0ZXMgdXNlICdhamF4X2NoYXAnIGluc3RlYWQgb2YgJ21hbmdhX2dldF9jaGFwdGVycycpXHJcbiAgICBjaGFwdGVyQWpheEFjdGlvbjogJ21hbmdhX2dldF9jaGFwdGVycycsXHJcblxyXG4gICAgLy8gRm9ybSBwYXJhbWV0ZXIgbmFtZSBmb3IgbWFuZ2EgSUQgKHNvbWUgc2l0ZXMgdXNlICdwb3N0X2lkJyBpbnN0ZWFkIG9mICdtYW5nYScpXHJcbiAgICBjaGFwdGVyRm9ybVBhcmFtOiAnbWFuZ2EnLFxyXG5cclxuICAgIC8vIEN1c3RvbSBoZWFkZXJzIGZvciBzaXRlcyB3aXRoIGFudGktYm90IHByb3RlY3Rpb24gKG1lcmdlZCB3aXRoIGRlZmF1bHRzKVxyXG4gICAgY3VzdG9tSGVhZGVyczoge30sXHJcblxyXG4gICAgLy8gVGFjaGl5b21pIHNvdXJjZSBuYW1lcyB0aGlzIGV4dGVuc2lvbiBtYXBzIHRvXHJcbiAgICB0YWNoaXlvbWlOYW1lczogW10sXHJcbn07XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gRGVmYXVsdCBTZWxlY3RvcnNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5jb25zdCBERUZBVUxUX1NFTEVDVE9SUyA9IHtcclxuICAgIC8vIExpc3QgcGFnZXNcclxuICAgIG1hbmdhSXRlbTogJ2Rpdi5wYWdlLWl0ZW0tZGV0YWlsLCAubWFuZ2FfX2l0ZW0nLFxyXG4gICAgbWFuZ2FMaW5rOiAnZGl2LnBvc3QtdGl0bGUgYSwgLm1hbmdhX19pdGVtIGEnLFxyXG4gICAgbWFuZ2FDb3ZlcjogJ2ltZycsXHJcbiAgICBuZXh0UGFnZTogJ2Rpdi5uYXYtcHJldmlvdXMgYSwgYS5uZXh0cG9zdHNsaW5rLCBuYXYubmF2aWdhdGlvbi1hamF4JyxcclxuXHJcbiAgICAvLyBTZWFyY2hcclxuICAgIHNlYXJjaEl0ZW06ICdkaXYuYy10YWJzLWl0ZW1fX2NvbnRlbnQsIC5tYW5nYV9faXRlbScsXHJcbiAgICBzZWFyY2hMaW5rOiAnZGl2LnBvc3QtdGl0bGUgYScsXHJcblxyXG4gICAgLy8gRGV0YWlscyBwYWdlXHJcbiAgICBkZXRhaWxUaXRsZTogJ2Rpdi5wb3N0LXRpdGxlIGgxLCBkaXYucG9zdC10aXRsZSBoMywgI21hbmdhLXRpdGxlIGgxJyxcclxuICAgIGRldGFpbENvdmVyOiAnZGl2LnN1bW1hcnlfaW1hZ2UgaW1nJyxcclxuICAgIGRldGFpbERlc2NyaXB0aW9uOiAnZGl2LmRlc2NyaXB0aW9uLXN1bW1hcnkgZGl2LnN1bW1hcnlfX2NvbnRlbnQsIGRpdi5tYW5nYS1leGNlcnB0JyxcclxuICAgIGRldGFpbEF1dGhvcjogJ2Rpdi5hdXRob3ItY29udGVudCBhLCBkaXYubWFuZ2EtYXV0aG9ycyBhJyxcclxuICAgIGRldGFpbEFydGlzdDogJ2Rpdi5hcnRpc3QtY29udGVudCBhJyxcclxuICAgIGRldGFpbFN0YXR1czogJ2Rpdi5zdW1tYXJ5LWNvbnRlbnQnLFxyXG4gICAgZGV0YWlsR2VucmVzOiAnZGl2LmdlbnJlcy1jb250ZW50IGEnLFxyXG4gICAgZGV0YWlsVGFnczogJ2Rpdi50YWdzLWNvbnRlbnQgYScsXHJcbiAgICAvLyBOb3RlOiBhbHROYW1lIGFuZCBzZXJpZXNUeXBlIGFyZSBmb3VuZCB2aWEgY3VzdG9tIGxvZ2ljLCBub3Qgc2VsZWN0b3JzXHJcblxyXG4gICAgLy8gQ2hhcHRlciBsaXN0XHJcbiAgICBjaGFwdGVyc0hvbGRlcjogJ2RpdltpZF49bWFuZ2EtY2hhcHRlcnMtaG9sZGVyXScsXHJcbiAgICBjaGFwdGVySXRlbTogJ2xpLndwLW1hbmdhLWNoYXB0ZXInLFxyXG4gICAgY2hhcHRlckxpbms6ICdhJyxcclxuICAgIGNoYXB0ZXJEYXRlOiAnc3Bhbi5jaGFwdGVyLXJlbGVhc2UtZGF0ZSwgc3Bhbi5jaGFwdGVyLXJlbGVhc2UtZGF0ZSBpJyxcclxuXHJcbiAgICAvLyBSZWFkZXJcclxuICAgIHBhZ2VCcmVhazogJ2Rpdi5wYWdlLWJyZWFrIGltZywgbGkuYmxvY2tzLWdhbGxlcnktaXRlbSBpbWcsIC5yZWFkaW5nLWNvbnRlbnQgaW1nJyxcclxufTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBTdGF0dXMgTWFwcGluZ3NcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5jb25zdCBTVEFUVVNfQ09NUExFVEVEID0gWydjb21wbGV0ZWQnLCAnY29tcGxldG8nLCAnY29tcGxldGFkbycsICdjb25jbHVcdTAwRURkbycsICdmaW5hbGl6YWRvJywgJ3Rlcm1pblx1MDBFOScsICdob1x1MDBFMG4gdGhcdTAwRTBuaCddO1xyXG5jb25zdCBTVEFUVVNfT05HT0lORyA9IFsnb25nb2luZycsICdlbSBsYW5cdTAwRTdhbWVudG8nLCAnZW4gY291cnMnLCAndXBkYXRpbmcnLCAnYXRpdm8nLCAnZGV2YW0gZWRpeW9yJywgJ1x1MDExMWFuZyB0aVx1MUVCRm4gaFx1MDBFMG5oJ107XHJcbmNvbnN0IFNUQVRVU19ISUFUVVMgPSBbJ29uIGhvbGQnLCAncGF1c2FkbycsICdlbiBlc3BlcmEnLCAnYmVrbGVtZWRlJywgJ1x1MDExMWFuZyBjaFx1MUVERCddO1xyXG5jb25zdCBTVEFUVVNfQ0FOQ0VMTEVEID0gWydjYW5jZWxlZCcsICdjYW5jZWxsZWQnLCAnY2FuY2VsYWRvJywgJ2lwdGFsIGVkaWxkaScsICdcdTAxMTFcdTAwRTMgaFx1MUVFN3knXTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBEZWZhdWx0IEhlYWRlcnNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5jb25zdCBERUZBVUxUX0hFQURFUlMgPSB7XHJcbiAgICAnVXNlci1BZ2VudCc6ICdNb3ppbGxhLzUuMCAoV2luZG93cyBOVCAxMC4wOyBXaW42NDsgeDY0KSBBcHBsZVdlYktpdC81MzcuMzYgKEtIVE1MLCBsaWtlIEdlY2tvKSBDaHJvbWUvMTIwLjAuMC4wIFNhZmFyaS81MzcuMzYnLFxyXG4gICAgJ0FjY2VwdCc6ICd0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLGFwcGxpY2F0aW9uL3htbDtxPTAuOSxpbWFnZS93ZWJwLCovKjtxPTAuOCcsXHJcbiAgICAnQWNjZXB0LUxhbmd1YWdlJzogJ2VuLVVTLGVuO3E9MC41JyxcclxufTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBGYWN0b3J5IEZ1bmN0aW9uXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIENyZWF0ZSBhIGNvbXBsZXRlIE1hZGFyYSBzb3VyY2UgZnJvbSBjb25maWcuXHJcbiAqIEBwYXJhbSB7T2JqZWN0fSBjb25maWcgLSBTb3VyY2UgY29uZmlndXJhdGlvblxyXG4gKiBAcmV0dXJucyB7T2JqZWN0fSAtIENvbXBsZXRlIHNvdXJjZSBpbXBsZW1lbnRhdGlvblxyXG4gKi9cclxuZnVuY3Rpb24gY3JlYXRlTWFkYXJhU291cmNlKGNvbmZpZykge1xyXG4gICAgY29uc3QgY2ZnID0geyAuLi5ERUZBVUxUX0NPTkZJRywgLi4uY29uZmlnIH07XHJcbiAgICBjb25zdCBzZWxlY3RvcnMgPSB7IC4uLkRFRkFVTFRfU0VMRUNUT1JTLCAuLi5jb25maWcuc2VsZWN0b3JzIH07XHJcbiAgICBjb25zdCByYXRlTGltaXRlciA9IGNyZWF0ZVJhdGVMaW1pdGVyKGNmZy5yYXRlTGltaXQpO1xyXG5cclxuICAgIC8vID09PT09PT09PT0gSFRUUCBDbGllbnQgd2l0aCBDbG91ZGZsYXJlIEhhbmRsaW5nID09PT09PT09PT1cclxuICAgIGFzeW5jIGZ1bmN0aW9uIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgPSAyLCB1c2VCcm93c2VyID0gZmFsc2UpIHtcclxuICAgICAgICBhd2FpdCByYXRlTGltaXRlci53YWl0KCk7XHJcblxyXG4gICAgICAgIC8vIFVzZSBicm93c2VyRmV0Y2ggZm9yIHNpdGVzIHdpdGggQ2xvdWRmbGFyZSBwcm90ZWN0aW9uXHJcbiAgICAgICAgaWYgKHVzZUJyb3dzZXIgJiYgdHlwZW9mIGJyb3dzZXJGZXRjaCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBVc2luZyBicm93c2VyRmV0Y2ggZm9yOmAsIHVybCk7XHJcbiAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgYnJvd3NlckZldGNoKHVybCk7XHJcbiAgICAgICAgICAgIGlmICghcmVzcG9uc2Uub2spIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c306IGJyb3dzZXJGZXRjaCBmYWlsZWRgKTtcclxuICAgICAgICAgICAgcmV0dXJuIHJlc3BvbnNlLnRleHQoKTtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgZmV0Y2godXJsLCB7XHJcbiAgICAgICAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgICAgICAgICAgLi4uREVGQVVMVF9IRUFERVJTLFxyXG4gICAgICAgICAgICAgICAgICAgICdSZWZlcmVyJzogY2ZnLmJhc2VVcmwgKyAnLycsXHJcbiAgICAgICAgICAgICAgICAgICAgLi4uY2ZnLmN1c3RvbUhlYWRlcnMsXHJcbiAgICAgICAgICAgICAgICB9LFxyXG4gICAgICAgICAgICB9KTtcclxuXHJcbiAgICAgICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDQyOSkge1xyXG4gICAgICAgICAgICAgICAgaWYgKHJldHJpZXMgPiAwKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgY29uc29sZS53YXJuKGBbJHtjZmcubmFtZX1dIFJhdGUgbGltaXRlZCwgd2FpdGluZy4uLmApO1xyXG4gICAgICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDIwMDAgKyBNYXRoLnJhbmRvbSgpICogMTAwMCk7XHJcbiAgICAgICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgLSAxKTtcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcignSFRUUCA0Mjk6IFJhdGUgTGltaXQgRXhjZWVkZWQnKTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgLy8gSGFuZGxlIENsb3VkZmxhcmUgY2hhbGxlbmdlc1xyXG4gICAgICAgICAgICBpZiAocmVzcG9uc2Uuc3RhdHVzID09PSA1MjIgfHwgcmVzcG9uc2Uuc3RhdHVzID09PSA0MDMgfHwgcmVzcG9uc2Uuc3RhdHVzID09PSA0MDEgfHwgcmVzcG9uc2Uuc3RhdHVzID09PSA1MDMpIHtcclxuICAgICAgICAgICAgICAgIGxldCBib2R5ID0gJyc7XHJcbiAgICAgICAgICAgICAgICB0cnkgeyBib2R5ID0gYXdhaXQgcmVzcG9uc2UudGV4dCgpOyB9IGNhdGNoIHsgfVxyXG5cclxuICAgICAgICAgICAgICAgIGlmIChib2R5LmluY2x1ZGVzKCdjZi1icm93c2VyLXZlcmlmaWNhdGlvbicpIHx8IGJvZHkuaW5jbHVkZXMoJ0p1c3QgYSBtb21lbnQnKSB8fCByZXNwb25zZS5zdGF0dXMgPT09IDUyMikge1xyXG4gICAgICAgICAgICAgICAgICAgIC8vIFRyeSBicm93c2VyRmV0Y2ggZmlyc3QgKHNoYXJlcyBjb29raWVzKVxyXG4gICAgICAgICAgICAgICAgICAgIGlmICh0eXBlb2YgYnJvd3NlckZldGNoID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIENsb3VkZmxhcmUgZGV0ZWN0ZWQsIHVzaW5nIGJyb3dzZXJGZXRjaC4uLmApO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcywgdHJ1ZSk7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgICAgIC8vIFRyeSByZXF1ZXN0Q2xvdWRmbGFyZVNlc3Npb24gYXMgZmFsbGJhY2tcclxuICAgICAgICAgICAgICAgICAgICBpZiAodHlwZW9mIHJlcXVlc3RDbG91ZGZsYXJlU2Vzc2lvbiA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBSZXF1ZXN0aW5nIENsb3VkZmxhcmUgc2Vzc2lvbi4uLmApO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCByZXN1bHQgPSBhd2FpdCByZXF1ZXN0Q2xvdWRmbGFyZVNlc3Npb24odXJsKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgaWYgKHJlc3VsdC5zdWNjZXNzKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSg1MDApO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzcG9uc2Uuc3RhdHVzfTogQ2xvdWRmbGFyZSBvciBzZXJ2ZXIgZXJyb3JgKTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgaWYgKCFyZXNwb25zZS5vaykge1xyXG4gICAgICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzcG9uc2Uuc3RhdHVzfSBmZXRjaGluZyAke3VybH1gKTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHJlc3BvbnNlLnRleHQoKTtcclxuICAgICAgICB9IGNhdGNoIChlcnJvcikge1xyXG4gICAgICAgICAgICAvLyBJZiBjb25uZWN0aW9uIGZhaWxzLCB0cnkgYnJvd3NlckZldGNoXHJcbiAgICAgICAgICAgIGlmIChyZXRyaWVzID4gMCAmJiB0eXBlb2YgYnJvd3NlckZldGNoID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBDb25uZWN0aW9uIGVycm9yLCB0cnlpbmcgYnJvd3NlckZldGNoOmAsIGVycm9yLm1lc3NhZ2UpO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgLSAxLCB0cnVlKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICBpZiAocmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDEwMDApO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgLSAxKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB0aHJvdyBlcnJvcjtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgYXN5bmMgZnVuY3Rpb24gcG9zdFJlcXVlc3QodXJsLCBmb3JtRGF0YSwgcmV0cmllcyA9IDIpIHtcclxuICAgICAgICBhd2FpdCByYXRlTGltaXRlci53YWl0KCk7XHJcblxyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgZmV0Y2godXJsLCB7XHJcbiAgICAgICAgICAgICAgICBtZXRob2Q6ICdQT1NUJyxcclxuICAgICAgICAgICAgICAgIGhlYWRlcnM6IHtcclxuICAgICAgICAgICAgICAgICAgICAuLi5ERUZBVUxUX0hFQURFUlMsXHJcbiAgICAgICAgICAgICAgICAgICAgJ1JlZmVyZXInOiBjZmcuYmFzZVVybCArICcvJyxcclxuICAgICAgICAgICAgICAgICAgICAnWC1SZXF1ZXN0ZWQtV2l0aCc6ICdYTUxIdHRwUmVxdWVzdCcsXHJcbiAgICAgICAgICAgICAgICAgICAgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi94LXd3dy1mb3JtLXVybGVuY29kZWQnLFxyXG4gICAgICAgICAgICAgICAgICAgIC4uLmNmZy5jdXN0b21IZWFkZXJzLFxyXG4gICAgICAgICAgICAgICAgfSxcclxuICAgICAgICAgICAgICAgIGJvZHk6IGZvcm1EYXRhLFxyXG4gICAgICAgICAgICB9KTtcclxuXHJcbiAgICAgICAgICAgIGlmICghcmVzcG9uc2Uub2spIHtcclxuICAgICAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c31gKTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHJlc3BvbnNlLnRleHQoKTtcclxuICAgICAgICB9IGNhdGNoIChlcnJvcikge1xyXG4gICAgICAgICAgICBpZiAocmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDEwMDApO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIHBvc3RSZXF1ZXN0KHVybCwgZm9ybURhdGEsIHJldHJpZXMgLSAxKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB0aHJvdyBlcnJvcjtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgLy8gPT09PT09PT09PSBQYXJzaW5nIEhlbHBlcnMgPT09PT09PT09PVxyXG4gICAgZnVuY3Rpb24gaW1hZ2VGcm9tRWxlbWVudChlbGVtZW50KSB7XHJcbiAgICAgICAgaWYgKCFlbGVtZW50KSByZXR1cm4gbnVsbDtcclxuXHJcbiAgICAgICAgLy8gVHJ5IG11bHRpcGxlIG1ldGhvZHMgdG8gZ2V0IHRoZSBhY3R1YWwgaW1hZ2UgVVJMXHJcbiAgICAgICAgLy8gVXNlIGRpcmVjdCBwcm9wZXJ0eSBhY2Nlc3MgZmlyc3QgKGxpa2UgTWFuZ2FCb3ggdGhlbWUpLCB0aGVuIGdldEF0dHJpYnV0ZVxyXG5cclxuICAgICAgICAvLyBDaGVjayBkYXRhLXNyYyBhdHRyaWJ1dGUgKGxhenkgbG9hZGluZykgLSBib3RoIHZpYSBwcm9wZXJ0eSBhbmQgZ2V0QXR0cmlidXRlXHJcbiAgICAgICAgbGV0IHNyYyA9IGVsZW1lbnQuZGF0YXNldD8uc3JjIHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdkYXRhLXNyYycpO1xyXG4gICAgICAgIGlmIChzcmMgJiYgIXNyYy5pbmNsdWRlcygnZGZsYXp5JykgJiYgIXNyYy5pbmNsdWRlcygncGxhY2Vob2xkZXInKSAmJiAhc3JjLmluY2x1ZGVzKCcvdGhlbWVzL21hZGFyYS9pbWFnZXMvJykpIHtcclxuICAgICAgICAgICAgcmV0dXJuIHNyYztcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIC8vIENoZWNrIGRhdGEtbGF6eS1zcmNcclxuICAgICAgICBzcmMgPSBlbGVtZW50LmRhdGFzZXQ/LmxhenlTcmMgfHwgZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ2RhdGEtbGF6eS1zcmMnKTtcclxuICAgICAgICBpZiAoc3JjICYmICFzcmMuaW5jbHVkZXMoJ2RmbGF6eScpICYmICFzcmMuaW5jbHVkZXMoJ3BsYWNlaG9sZGVyJykgJiYgIXNyYy5pbmNsdWRlcygnL3RoZW1lcy9tYWRhcmEvaW1hZ2VzLycpKSB7XHJcbiAgICAgICAgICAgIHJldHVybiBzcmM7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICAvLyBDaGVjayBkYXRhLXNyY3NldCBvciBzcmNzZXQgLSBnZXQgdGhlIGZpcnN0IFVSTCAoc21hbGxlciwgZmFzdGVyKVxyXG4gICAgICAgIGNvbnN0IHNyY3NldCA9IGVsZW1lbnQuZGF0YXNldD8uc3Jjc2V0IHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdkYXRhLXNyY3NldCcpIHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdzcmNzZXQnKTtcclxuICAgICAgICBpZiAoc3Jjc2V0KSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGZpcnN0VXJsID0gc3Jjc2V0LnNwbGl0KCcsJylbMF0udHJpbSgpLnNwbGl0KCcgJylbMF07XHJcbiAgICAgICAgICAgIGlmIChmaXJzdFVybCAmJiBmaXJzdFVybC5zdGFydHNXaXRoKCdodHRwJykgJiYgIWZpcnN0VXJsLmluY2x1ZGVzKCdkZmxhenknKSkge1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIGZpcnN0VXJsO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICAvLyBDaGVjayBkYXRhLWNmc3JjIChDbG91ZGZsYXJlKVxyXG4gICAgICAgIHNyYyA9IGVsZW1lbnQuZGF0YXNldD8uY2ZzcmMgfHwgZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ2RhdGEtY2ZzcmMnKTtcclxuICAgICAgICBpZiAoc3JjICYmICFzcmMuaW5jbHVkZXMoJ2RmbGF6eScpICYmICFzcmMuaW5jbHVkZXMoJ3BsYWNlaG9sZGVyJykgJiYgIXNyYy5pbmNsdWRlcygnL3RoZW1lcy9tYWRhcmEvaW1hZ2VzLycpKSB7XHJcbiAgICAgICAgICAgIHJldHVybiBzcmM7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICAvLyBGaW5hbGx5IHRyeSBzcmMgLSBkaXJlY3QgcHJvcGVydHkgb3IgZ2V0QXR0cmlidXRlXHJcbiAgICAgICAgc3JjID0gZWxlbWVudC5zcmMgfHwgZWxlbWVudC5nZXRBdHRyaWJ1dGUoJ3NyYycpO1xyXG4gICAgICAgIGlmIChzcmMgJiYgIXNyYy5pbmNsdWRlcygnZGZsYXp5JykgJiYgIXNyYy5pbmNsdWRlcygncGxhY2Vob2xkZXInKSAmJiAhc3JjLmluY2x1ZGVzKCcvdGhlbWVzL21hZGFyYS9pbWFnZXMvJykpIHtcclxuICAgICAgICAgICAgcmV0dXJuIHNyYztcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIHJldHVybiBudWxsO1xyXG4gICAgfVxyXG5cclxuICAgIGZ1bmN0aW9uIHBhcnNlU3RhdHVzKHN0YXR1c1RleHQpIHtcclxuICAgICAgICBpZiAoIXN0YXR1c1RleHQpIHJldHVybiAndW5rbm93bic7XHJcbiAgICAgICAgY29uc3Qgc3RhdHVzID0gc3RhdHVzVGV4dC50b0xvd2VyQ2FzZSgpLnRyaW0oKTtcclxuICAgICAgICBpZiAoU1RBVFVTX0NPTVBMRVRFRC5zb21lKHMgPT4gc3RhdHVzLmluY2x1ZGVzKHMpKSkgcmV0dXJuICdjb21wbGV0ZWQnO1xyXG4gICAgICAgIGlmIChTVEFUVVNfT05HT0lORy5zb21lKHMgPT4gc3RhdHVzLmluY2x1ZGVzKHMpKSkgcmV0dXJuICdvbmdvaW5nJztcclxuICAgICAgICBpZiAoU1RBVFVTX0hJQVRVUy5zb21lKHMgPT4gc3RhdHVzLmluY2x1ZGVzKHMpKSkgcmV0dXJuICdoaWF0dXMnO1xyXG4gICAgICAgIGlmIChTVEFUVVNfQ0FOQ0VMTEVELnNvbWUocyA9PiBzdGF0dXMuaW5jbHVkZXMocykpKSByZXR1cm4gJ2NhbmNlbGxlZCc7XHJcbiAgICAgICAgcmV0dXJuICd1bmtub3duJztcclxuICAgIH1cclxuXHJcbiAgICBmdW5jdGlvbiBwYXJzZVJlbGF0aXZlRGF0ZShkYXRlU3RyaW5nKSB7XHJcbiAgICAgICAgY29uc3Qgbm93ID0gRGF0ZS5ub3coKTtcclxuICAgICAgICBjb25zdCBtYXRjaCA9IGRhdGVTdHJpbmcubWF0Y2goLyhcXGQrKS8pO1xyXG4gICAgICAgIGlmICghbWF0Y2gpIHJldHVybiBub3c7XHJcblxyXG4gICAgICAgIGNvbnN0IG51bSA9IHBhcnNlSW50KG1hdGNoWzFdLCAxMCk7XHJcbiAgICAgICAgY29uc3Qgc3RyID0gZGF0ZVN0cmluZy50b0xvd2VyQ2FzZSgpO1xyXG5cclxuICAgICAgICBpZiAoc3RyLmluY2x1ZGVzKCdzZWNvbmQnKSkgcmV0dXJuIG5vdyAtIG51bSAqIDEwMDA7XHJcbiAgICAgICAgaWYgKHN0ci5pbmNsdWRlcygnbWludXRlJykgfHwgc3RyLmluY2x1ZGVzKCdtaW4nKSkgcmV0dXJuIG5vdyAtIG51bSAqIDYwICogMTAwMDtcclxuICAgICAgICBpZiAoc3RyLmluY2x1ZGVzKCdob3VyJykpIHJldHVybiBub3cgLSBudW0gKiA2MCAqIDYwICogMTAwMDtcclxuICAgICAgICBpZiAoc3RyLmluY2x1ZGVzKCdkYXknKSkgcmV0dXJuIG5vdyAtIG51bSAqIDI0ICogNjAgKiA2MCAqIDEwMDA7XHJcbiAgICAgICAgaWYgKHN0ci5pbmNsdWRlcygnd2VlaycpKSByZXR1cm4gbm93IC0gbnVtICogNyAqIDI0ICogNjAgKiA2MCAqIDEwMDA7XHJcbiAgICAgICAgaWYgKHN0ci5pbmNsdWRlcygnbW9udGgnKSkgcmV0dXJuIG5vdyAtIG51bSAqIDMwICogMjQgKiA2MCAqIDYwICogMTAwMDtcclxuICAgICAgICBpZiAoc3RyLmluY2x1ZGVzKCd5ZWFyJykpIHJldHVybiBub3cgLSBudW0gKiAzNjUgKiAyNCAqIDYwICogNjAgKiAxMDAwO1xyXG5cclxuICAgICAgICByZXR1cm4gbm93O1xyXG4gICAgfVxyXG5cclxuICAgIGZ1bmN0aW9uIHBhcnNlQ2hhcHRlckRhdGUoZGF0ZVRleHQpIHtcclxuICAgICAgICBpZiAoIWRhdGVUZXh0KSByZXR1cm4gRGF0ZS5ub3coKTtcclxuICAgICAgICBkYXRlVGV4dCA9IGRhdGVUZXh0LnRyaW0oKTtcclxuXHJcbiAgICAgICAgaWYgKGRhdGVUZXh0LnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoJ2FnbycpKSByZXR1cm4gcGFyc2VSZWxhdGl2ZURhdGUoZGF0ZVRleHQpO1xyXG4gICAgICAgIGlmIChkYXRlVGV4dC50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKCd5ZXN0ZXJkYXknKSkgcmV0dXJuIERhdGUubm93KCkgLSAyNCAqIDYwICogNjAgKiAxMDAwO1xyXG4gICAgICAgIGlmIChkYXRlVGV4dC50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKCd0b2RheScpKSByZXR1cm4gRGF0ZS5ub3coKTtcclxuXHJcbiAgICAgICAgY29uc3QgcGFyc2VkID0gRGF0ZS5wYXJzZShkYXRlVGV4dCk7XHJcbiAgICAgICAgcmV0dXJuIGlzTmFOKHBhcnNlZCkgPyBEYXRlLm5vdygpIDogcGFyc2VkO1xyXG4gICAgfVxyXG5cclxuICAgIGZ1bmN0aW9uIGV4dHJhY3RTbHVnKHVybCkge1xyXG4gICAgICAgIGNvbnN0IG1hdGNoID0gdXJsLm1hdGNoKG5ldyBSZWdFeHAoYC8ke2NmZy5tYW5nYVN1YlN0cmluZ30vKFteL10rKWApKTtcclxuICAgICAgICByZXR1cm4gbWF0Y2ggPyBtYXRjaFsxXS5yZXBsYWNlKC9cXC8kLywgJycpIDogbnVsbDtcclxuICAgIH1cclxuXHJcbiAgICBmdW5jdGlvbiBwYXJzZU1hbmdhTGlzdChkb2MsIGl0ZW1TZWxlY3RvciwgbGlua1NlbGVjdG9yKSB7XHJcbiAgICAgICAgY29uc3QgaXRlbXMgPSBbXTtcclxuICAgICAgICBjb25zdCBtYW5nYUl0ZW1zID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoaXRlbVNlbGVjdG9yKTtcclxuXHJcbiAgICAgICAgZm9yIChjb25zdCBpdGVtIG9mIG1hbmdhSXRlbXMpIHtcclxuICAgICAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHRpdGxlTGluayA9IGl0ZW0ucXVlcnlTZWxlY3RvcihsaW5rU2VsZWN0b3IpO1xyXG4gICAgICAgICAgICAgICAgaWYgKCF0aXRsZUxpbmspIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgICAgIGNvbnN0IHRpdGxlID0gdGl0bGVMaW5rLnRleHRDb250ZW50LnRyaW0oKTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IG1hbmdhVXJsID0gdGl0bGVMaW5rLmdldEF0dHJpYnV0ZSgnaHJlZicpO1xyXG4gICAgICAgICAgICAgICAgY29uc3Qgc2x1ZyA9IGV4dHJhY3RTbHVnKG1hbmdhVXJsKTtcclxuICAgICAgICAgICAgICAgIGlmICghc2x1ZykgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICAgICAgLy8gTG9vayBmb3IgaW1hZ2UgLSB0cnkgLml0ZW0tdGh1bWIgaW1nIGZpcnN0LCB0aGVuIGZhbGxiYWNrIHRvIGFueSBpbWdcclxuICAgICAgICAgICAgICAgIGxldCBpbWcgPSBpdGVtLnF1ZXJ5U2VsZWN0b3IoJy5pdGVtLXRodW1iIGltZywgLmMtaW1hZ2UtaG92ZXIgaW1nJyk7XHJcbiAgICAgICAgICAgICAgICBpZiAoIWltZykge1xyXG4gICAgICAgICAgICAgICAgICAgIGltZyA9IGl0ZW0ucXVlcnlTZWxlY3RvcignaW1nJyk7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICBjb25zdCBjb3ZlclVybCA9IGltZyA/IGltYWdlRnJvbUVsZW1lbnQoaW1nKSA6IG51bGw7XHJcblxyXG4gICAgICAgICAgICAgICAgaXRlbXMucHVzaCh7XHJcbiAgICAgICAgICAgICAgICAgICAgaWQ6IHNsdWcsXHJcbiAgICAgICAgICAgICAgICAgICAgdGl0bGUsXHJcbiAgICAgICAgICAgICAgICAgICAgY292ZXJVcmw6IGZpeFVybChjb3ZlclVybCwgY2ZnLmJhc2VVcmwpLFxyXG4gICAgICAgICAgICAgICAgfSk7XHJcbiAgICAgICAgICAgIH0gY2F0Y2ggeyB9XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHJldHVybiBpdGVtcztcclxuICAgIH1cclxuXHJcbiAgICBmdW5jdGlvbiBoYXNOZXh0UGFnZShkb2MpIHtcclxuICAgICAgICByZXR1cm4gISFkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMubmV4dFBhZ2UpO1xyXG4gICAgfVxyXG5cclxuICAgIC8vID09PT09PT09PT0gUmV0dXJuIFNvdXJjZSBJbXBsZW1lbnRhdGlvbiA9PT09PT09PT09XHJcbiAgICByZXR1cm4ge1xyXG4gICAgICAgIGdldFRhY2hpeW9taVNvdXJjZU5hbWVzOiAoKSA9PiBjZmcudGFjaGl5b21pTmFtZXMubGVuZ3RoID8gY2ZnLnRhY2hpeW9taU5hbWVzIDogW2NmZy5uYW1lXSxcclxuXHJcbiAgICAgICAgZ2V0SW1hZ2VIZWFkZXJzOiAoKSA9PiAoe1xyXG4gICAgICAgICAgICAnUmVmZXJlcic6IGNmZy5iYXNlVXJsICsgJy8nLFxyXG4gICAgICAgICAgICAnVXNlci1BZ2VudCc6IERFRkFVTFRfSEVBREVSU1snVXNlci1BZ2VudCddLFxyXG4gICAgICAgIH0pLFxyXG5cclxuICAgICAgICBhc3luYyBnZXRQb3B1bGFyTWFuZ2EocGFnZSkge1xyXG4gICAgICAgICAgICBjb25zdCBwYWdlU3RyID0gcGFnZSA9PT0gMSA/ICcnIDogYHBhZ2UvJHtwYWdlfS9gO1xyXG4gICAgICAgICAgICBjb25zdCB1cmwgPSBgJHtjZmcuYmFzZVVybH0vJHtjZmcubWFuZ2FTdWJTdHJpbmd9LyR7cGFnZVN0cn0/bV9vcmRlcmJ5PXZpZXdzYDtcclxuICAgICAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICAgICAgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYywgc2VsZWN0b3JzLm1hbmdhSXRlbSwgc2VsZWN0b3JzLm1hbmdhTGluayksXHJcbiAgICAgICAgICAgICAgICBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jKSxcclxuICAgICAgICAgICAgfTtcclxuICAgICAgICB9LFxyXG5cclxuICAgICAgICBhc3luYyBnZXRMYXRlc3RNYW5nYShwYWdlKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHBhZ2VTdHIgPSBwYWdlID09PSAxID8gJycgOiBgcGFnZS8ke3BhZ2V9L2A7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS8ke2NmZy5tYW5nYVN1YlN0cmluZ30vJHtwYWdlU3RyfT9tX29yZGVyYnk9bGF0ZXN0YDtcclxuICAgICAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICAgICAgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYywgc2VsZWN0b3JzLm1hbmdhSXRlbSwgc2VsZWN0b3JzLm1hbmdhTGluayksXHJcbiAgICAgICAgICAgICAgICBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jKSxcclxuICAgICAgICAgICAgfTtcclxuICAgICAgICB9LFxyXG5cclxuICAgICAgICBhc3luYyBzZWFyY2hNYW5nYShxdWVyeSwgcGFnZSkge1xyXG4gICAgICAgICAgICBjb25zdCBwYWdlU3RyID0gcGFnZSA9PT0gMSA/ICcnIDogYHBhZ2UvJHtwYWdlfS9gO1xyXG4gICAgICAgICAgICBjb25zdCB1cmwgPSBgJHtjZmcuYmFzZVVybH0vJHtwYWdlU3RyfT9zPSR7ZW5jb2RlVVJJQ29tcG9uZW50KHF1ZXJ5KX0mcG9zdF90eXBlPXdwLW1hbmdhYDtcclxuICAgICAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICAgICAgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYywgc2VsZWN0b3JzLnNlYXJjaEl0ZW0sIHNlbGVjdG9ycy5zZWFyY2hMaW5rKSxcclxuICAgICAgICAgICAgICAgIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MpLFxyXG4gICAgICAgICAgICB9O1xyXG4gICAgICAgIH0sXHJcblxyXG4gICAgICAgIGFzeW5jIGdldE1hbmdhRGV0YWlscyhtYW5nYUlkKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS8ke2NmZy5tYW5nYVN1YlN0cmluZ30vJHttYW5nYUlkfS9gO1xyXG4gICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgICAgIC8vIFRpdGxlXHJcbiAgICAgICAgICAgIGNvbnN0IHRpdGxlRWwgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuZGV0YWlsVGl0bGUpO1xyXG4gICAgICAgICAgICBjb25zdCB0aXRsZSA9IHRpdGxlRWwgPyB0aXRsZUVsLnRleHRDb250ZW50LnRyaW0oKSA6IG1hbmdhSWQ7XHJcblxyXG4gICAgICAgICAgICAvLyBUaHVtYm5haWxcclxuICAgICAgICAgICAgY29uc3QgdGh1bWJFbCA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5kZXRhaWxDb3Zlcik7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIENvdmVyIHNlbGVjdG9yOiAke3NlbGVjdG9ycy5kZXRhaWxDb3Zlcn1gKTtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gQ292ZXIgZWxlbWVudCBmb3VuZDpgLCAhIXRodW1iRWwpO1xyXG4gICAgICAgICAgICBpZiAodGh1bWJFbCkge1xyXG4gICAgICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gQ292ZXIgZWxlbWVudCBIVE1MOmAsIHRodW1iRWwub3V0ZXJIVE1MPy5zdWJzdHJpbmcoMCwgMjAwKSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgY29uc3QgcmF3VGh1bWIgPSB0aHVtYkVsID8gaW1hZ2VGcm9tRWxlbWVudCh0aHVtYkVsKSA6IG51bGw7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIFJhdyB0aHVtYm5haWwgZnJvbSBpbWFnZUZyb21FbGVtZW50OmAsIHJhd1RodW1iKTtcclxuICAgICAgICAgICAgY29uc3QgdGh1bWJuYWlsID0gcmF3VGh1bWIgPyBmaXhVcmwocmF3VGh1bWIsIGNmZy5iYXNlVXJsKSA6IG51bGw7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIEZpbmFsIHRodW1ibmFpbCBVUkw6YCwgdGh1bWJuYWlsKTtcclxuXHJcbiAgICAgICAgICAgIC8vIERlc2NyaXB0aW9uXHJcbiAgICAgICAgICAgIGNvbnN0IGRlc2NFbCA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5kZXRhaWxEZXNjcmlwdGlvbik7XHJcbiAgICAgICAgICAgIGxldCBkZXNjcmlwdGlvbiA9ICcnO1xyXG4gICAgICAgICAgICBpZiAoZGVzY0VsKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBwYXJhZ3JhcGhzID0gZGVzY0VsLnF1ZXJ5U2VsZWN0b3JBbGwoJ3AnKTtcclxuICAgICAgICAgICAgICAgIGlmIChwYXJhZ3JhcGhzLmxlbmd0aCA+IDApIHtcclxuICAgICAgICAgICAgICAgICAgICBkZXNjcmlwdGlvbiA9IEFycmF5LmZyb20ocGFyYWdyYXBocykubWFwKHAgPT4gcC50ZXh0Q29udGVudC50cmltKCkpLmpvaW4oJ1xcblxcbicpO1xyXG4gICAgICAgICAgICAgICAgfSBlbHNlIHtcclxuICAgICAgICAgICAgICAgICAgICBkZXNjcmlwdGlvbiA9IGRlc2NFbC50ZXh0Q29udGVudC50cmltKCk7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vIEF1dGhvclxyXG4gICAgICAgICAgICBjb25zdCBhdXRob3JFbCA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5kZXRhaWxBdXRob3IpO1xyXG4gICAgICAgICAgICBjb25zdCBhdXRob3IgPSBhdXRob3JFbCA/IGF1dGhvckVsLnRleHRDb250ZW50LnRyaW0oKSA6IG51bGw7XHJcblxyXG4gICAgICAgICAgICAvLyBBcnRpc3RcclxuICAgICAgICAgICAgY29uc3QgYXJ0aXN0RWwgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuZGV0YWlsQXJ0aXN0KTtcclxuICAgICAgICAgICAgY29uc3QgYXJ0aXN0ID0gYXJ0aXN0RWwgPyBhcnRpc3RFbC50ZXh0Q29udGVudC50cmltKCkgOiBudWxsO1xyXG5cclxuICAgICAgICAgICAgLy8gU3RhdHVzXHJcbiAgICAgICAgICAgIGNvbnN0IHN0YXR1c0VsID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmRldGFpbFN0YXR1cyk7XHJcbiAgICAgICAgICAgIGNvbnN0IHN0YXR1cyA9IHN0YXR1c0VsID8gcGFyc2VTdGF0dXMoc3RhdHVzRWwudGV4dENvbnRlbnQpIDogJ3Vua25vd24nO1xyXG5cclxuICAgICAgICAgICAgLy8gR2VucmVzXHJcbiAgICAgICAgICAgIGNvbnN0IGdlbnJlRWxzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoc2VsZWN0b3JzLmRldGFpbEdlbnJlcyk7XHJcbiAgICAgICAgICAgIGNvbnN0IGdlbnJlcyA9IEFycmF5LmZyb20oZ2VucmVFbHMpLm1hcChlbCA9PiBlbC50ZXh0Q29udGVudC50cmltKCkpO1xyXG5cclxuICAgICAgICAgICAgLy8gQWx0IHRpdGxlcyAtIGZpbmQgdXNpbmcgY3VzdG9tIGxvZ2ljIHNpbmNlIDpjb250YWlucygpIGlzIG5vdCB2YWxpZCBDU1NcclxuICAgICAgICAgICAgbGV0IGFsdFRpdGxlcyA9IFtdO1xyXG4gICAgICAgICAgICBjb25zdCBwb3N0Q29udGVudEl0ZW1zID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJy5wb3N0LWNvbnRlbnRfaXRlbScpO1xyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGl0ZW0gb2YgcG9zdENvbnRlbnRJdGVtcykge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgaGVhZGluZyA9IGl0ZW0ucXVlcnlTZWxlY3RvcignLnN1bW1hcnktaGVhZGluZywgaDUnKTtcclxuICAgICAgICAgICAgICAgIGlmIChoZWFkaW5nICYmIGhlYWRpbmcudGV4dENvbnRlbnQudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnYWx0JykpIHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBjb250ZW50ID0gaXRlbS5xdWVyeVNlbGVjdG9yKCcuc3VtbWFyeS1jb250ZW50Jyk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKGNvbnRlbnQpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgYWx0VGl0bGVzID0gW2NvbnRlbnQudGV4dENvbnRlbnQudHJpbSgpXTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgYnJlYWs7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICAgICAgaWQ6IG1hbmdhSWQsXHJcbiAgICAgICAgICAgICAgICB0aXRsZSxcclxuICAgICAgICAgICAgICAgIGNvdmVyVXJsOiB0aHVtYm5haWwsXHJcbiAgICAgICAgICAgICAgICBkZXNjcmlwdGlvbixcclxuICAgICAgICAgICAgICAgIGF1dGhvcixcclxuICAgICAgICAgICAgICAgIGFydGlzdCxcclxuICAgICAgICAgICAgICAgIHN0YXR1cyxcclxuICAgICAgICAgICAgICAgIGdlbnJlcyxcclxuICAgICAgICAgICAgICAgIGFsdFRpdGxlcyxcclxuICAgICAgICAgICAgICAgIHVybCxcclxuICAgICAgICAgICAgfTtcclxuICAgICAgICB9LFxyXG5cclxuICAgICAgICBhc3luYyBnZXRDaGFwdGVyTGlzdChtYW5nYUlkKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHVybCA9IGAke2NmZy5iYXNlVXJsfS8ke2NmZy5tYW5nYVN1YlN0cmluZ30vJHttYW5nYUlkfS9gO1xyXG4gICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgICAgIC8vIENoZWNrIGZvciBBSkFYIGNoYXB0ZXIgbG9hZGluZ1xyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyc0hvbGRlciA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5jaGFwdGVyc0hvbGRlcik7XHJcbiAgICAgICAgICAgIGxldCBjaGFwdGVyRWxlbWVudHMgPSBkb2MucXVlcnlTZWxlY3RvckFsbChzZWxlY3RvcnMuY2hhcHRlckl0ZW0pO1xyXG5cclxuICAgICAgICAgICAgLy8gSWYgbm8gY2hhcHRlcnMgZm91bmQsIHRyeSBBSkFYIGVuZHBvaW50XHJcbiAgICAgICAgICAgIGlmIChjaGFwdGVyRWxlbWVudHMubGVuZ3RoID09PSAwICYmIGNoYXB0ZXJzSG9sZGVyKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBtYW5nYUlkQXR0ciA9IGNoYXB0ZXJzSG9sZGVyLmdldEF0dHJpYnV0ZSgnZGF0YS1pZCcpO1xyXG5cclxuICAgICAgICAgICAgICAgIC8vIFRyeSBuZXcgQUpBWCBlbmRwb2ludCBmaXJzdFxyXG4gICAgICAgICAgICAgICAgaWYgKGNmZy51c2VOZXdDaGFwdGVyRW5kcG9pbnQpIHtcclxuICAgICAgICAgICAgICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBhamF4VXJsID0gYCR7Y2ZnLmJhc2VVcmx9LyR7Y2ZnLm1hbmdhU3ViU3RyaW5nfS8ke21hbmdhSWR9L2FqYXgvY2hhcHRlcnMvYDtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgYWpheEh0bWwgPSBhd2FpdCBwb3N0UmVxdWVzdChhamF4VXJsLCAnJyk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGFqYXhEb2MgPSBwYXJzZUhUTUxEb2MoYWpheEh0bWwpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjaGFwdGVyRWxlbWVudHMgPSBhamF4RG9jLnF1ZXJ5U2VsZWN0b3JBbGwoc2VsZWN0b3JzLmNoYXB0ZXJJdGVtKTtcclxuICAgICAgICAgICAgICAgICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnNvbGUud2FybihgWyR7Y2ZnLm5hbWV9XSBOZXcgY2hhcHRlciBlbmRwb2ludCBmYWlsZWQ6YCwgZS5tZXNzYWdlKTtcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAgICAgLy8gRmFsbCBiYWNrIHRvIG9sZCBhZG1pbi1hamF4LnBocCBlbmRwb2ludFxyXG4gICAgICAgICAgICAgICAgaWYgKGNoYXB0ZXJFbGVtZW50cy5sZW5ndGggPT09IDAgJiYgbWFuZ2FJZEF0dHIpIHtcclxuICAgICAgICAgICAgICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBmb3JtRGF0YSA9IGBhY3Rpb249JHtjZmcuY2hhcHRlckFqYXhBY3Rpb259JiR7Y2ZnLmNoYXB0ZXJGb3JtUGFyYW19PSR7bWFuZ2FJZEF0dHJ9YDtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgYWpheFVybCA9IGAke2NmZy5iYXNlVXJsfS93cC1hZG1pbi9hZG1pbi1hamF4LnBocGA7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGFqYXhIdG1sID0gYXdhaXQgcG9zdFJlcXVlc3QoYWpheFVybCwgZm9ybURhdGEpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBhamF4RG9jID0gcGFyc2VIVE1MRG9jKGFqYXhIdG1sKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY2hhcHRlckVsZW1lbnRzID0gYWpheERvYy5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9ycy5jaGFwdGVySXRlbSk7XHJcbiAgICAgICAgICAgICAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zb2xlLndhcm4oYFske2NmZy5uYW1lfV0gT2xkIGNoYXB0ZXIgZW5kcG9pbnQgZmFpbGVkOmAsIGUubWVzc2FnZSk7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVycyA9IFtdO1xyXG5cclxuICAgICAgICAgICAgZm9yIChjb25zdCBlbGVtZW50IG9mIGNoYXB0ZXJFbGVtZW50cykge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgbGlua0VsID0gZWxlbWVudC5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5jaGFwdGVyTGluayk7XHJcbiAgICAgICAgICAgICAgICBpZiAoIWxpbmtFbCkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICAgICAgY29uc3QgY2hhcHRlclVybCA9IGxpbmtFbC5nZXRBdHRyaWJ1dGUoJ2hyZWYnKTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJOYW1lID0gbGlua0VsLnRleHRDb250ZW50LnRyaW0oKTtcclxuXHJcbiAgICAgICAgICAgICAgICAvLyBFeHRyYWN0IGNoYXB0ZXIgc2x1ZyBmcm9tIFVSTFxyXG4gICAgICAgICAgICAgICAgY29uc3QgY2hhcHRlck1hdGNoID0gY2hhcHRlclVybC5tYXRjaCgvXFwvKFteXFwvXSspXFwvPyQvKTtcclxuICAgICAgICAgICAgICAgIGlmICghY2hhcHRlck1hdGNoKSBjb250aW51ZTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJTbHVnID0gY2hhcHRlck1hdGNoWzFdO1xyXG5cclxuICAgICAgICAgICAgICAgIC8vIFBhcnNlIGNoYXB0ZXIgbnVtYmVyIC0gdHJ5IG11bHRpcGxlIHBhdHRlcm5zXHJcbiAgICAgICAgICAgICAgICBsZXQgY2hhcHRlck51bWJlciA9IDA7XHJcblxyXG4gICAgICAgICAgICAgICAgLy8gUGF0dGVybiAxOiBcImNoYXB0ZXIgWFwiIG9yIFwiY2guIFhcIiBvciBcImNoIFhcIlxyXG4gICAgICAgICAgICAgICAgbGV0IG51bU1hdGNoID0gY2hhcHRlck5hbWUubWF0Y2goLyg/OmNoYXB0ZXJ8Y2hcXC4/KVstIF0/KFxcZCsoPzpcXC5cXGQrKT8pL2kpO1xyXG4gICAgICAgICAgICAgICAgaWYgKG51bU1hdGNoKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgY2hhcHRlck51bWJlciA9IHBhcnNlRmxvYXQobnVtTWF0Y2hbMV0pO1xyXG4gICAgICAgICAgICAgICAgfSBlbHNlIHtcclxuICAgICAgICAgICAgICAgICAgICAvLyBQYXR0ZXJuIDI6IFRyeSBleHRyYWN0aW5nIG51bWJlciBmcm9tIFVSTCBzbHVnIChlLmcuLCBcImNoYXB0ZXItMjE4XCIpXHJcbiAgICAgICAgICAgICAgICAgICAgY29uc3Qgc2x1Z051bU1hdGNoID0gY2hhcHRlclNsdWcubWF0Y2goLyg/OmNoYXB0ZXJ8Y2h8ZXB8ZXBpc29kZSlbLSBdPyhcXGQrKD86XFwuXFxkKyk/KS9pKTtcclxuICAgICAgICAgICAgICAgICAgICBpZiAoc2x1Z051bU1hdGNoKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJOdW1iZXIgPSBwYXJzZUZsb2F0KHNsdWdOdW1NYXRjaFsxXSk7XHJcbiAgICAgICAgICAgICAgICAgICAgfSBlbHNlIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgLy8gUGF0dGVybiAzOiBKdXN0IGZpbmQgYW55IG51bWJlciBpbiB0aGUgbmFtZVxyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBhbnlOdW1NYXRjaCA9IGNoYXB0ZXJOYW1lLm1hdGNoKC8oXFxkKyg/OlxcLlxcZCspPykvKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgaWYgKGFueU51bU1hdGNoKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICBjaGFwdGVyTnVtYmVyID0gcGFyc2VGbG9hdChhbnlOdW1NYXRjaFsxXSk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAgICAgLy8gUGFyc2UgZGF0ZVxyXG4gICAgICAgICAgICAgICAgY29uc3QgZGF0ZUVsID0gZWxlbWVudC5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5jaGFwdGVyRGF0ZSk7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBkYXRlVGV4dCA9IGRhdGVFbCA/IGRhdGVFbC50ZXh0Q29udGVudC50cmltKCkgOiBudWxsO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgdXBsb2FkRGF0ZSA9IGRhdGVUZXh0ID8gcGFyc2VDaGFwdGVyRGF0ZShkYXRlVGV4dCkgOiBEYXRlLm5vdygpO1xyXG5cclxuICAgICAgICAgICAgICAgIGNoYXB0ZXJzLnB1c2goe1xyXG4gICAgICAgICAgICAgICAgICAgIGlkOiBgJHttYW5nYUlkfS8ke2NoYXB0ZXJTbHVnfWAsXHJcbiAgICAgICAgICAgICAgICAgICAgbmFtZTogY2hhcHRlck5hbWUsXHJcbiAgICAgICAgICAgICAgICAgICAgY2hhcHRlck51bWJlcixcclxuICAgICAgICAgICAgICAgICAgICB1cGxvYWREYXRlLFxyXG4gICAgICAgICAgICAgICAgfSk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vIFNvcnQgY2hhcHRlcnMgYnkgbnVtYmVyIGRlc2NlbmRpbmdcclxuICAgICAgICAgICAgY2hhcHRlcnMuc29ydCgoYSwgYikgPT4gYi5jaGFwdGVyTnVtYmVyIC0gYS5jaGFwdGVyTnVtYmVyKTtcclxuXHJcbiAgICAgICAgICAgIHJldHVybiBjaGFwdGVycztcclxuICAgICAgICB9LFxyXG5cclxuICAgICAgICBhc3luYyBnZXRDaGFwdGVyUGFnZXMoY2hhcHRlcklkKSB7XHJcbiAgICAgICAgICAgIC8vIGNoYXB0ZXJJZCBmb3JtYXQ6IFwibWFuZ2Etc2x1Zy9jaGFwdGVyLXNsdWdcIlxyXG4gICAgICAgICAgICBjb25zdCB1cmwgPSBgJHtjZmcuYmFzZVVybH0vJHtjZmcubWFuZ2FTdWJTdHJpbmd9LyR7Y2hhcHRlcklkfS8/c3R5bGU9bGlzdGA7XHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgcGFnZXMgPSBbXTtcclxuICAgICAgICAgICAgY29uc3QgcGFnZUVsZW1lbnRzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoc2VsZWN0b3JzLnBhZ2VCcmVhayk7XHJcblxyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGltZyBvZiBwYWdlRWxlbWVudHMpIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHNyYyA9IGltYWdlRnJvbUVsZW1lbnQoaW1nKTtcclxuICAgICAgICAgICAgICAgIGlmIChzcmMgJiYgIXNyYy5pbmNsdWRlcygnbG9nbycpICYmICFzcmMuaW5jbHVkZXMoJ2ljb24nKSAmJiAhc3JjLmluY2x1ZGVzKCdhdmF0YXInKSkge1xyXG4gICAgICAgICAgICAgICAgICAgIHBhZ2VzLnB1c2goc3JjLnRyaW0oKSk7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIHJldHVybiBwYWdlcztcclxuICAgICAgICB9LFxyXG4gICAgfTtcclxufVxyXG5cclxubW9kdWxlLmV4cG9ydHMgPSB7IGNyZWF0ZU1hZGFyYVNvdXJjZSwgREVGQVVMVF9TRUxFQ1RPUlMsIERFRkFVTFRfSEVBREVSUyB9O1xyXG4iLCAiLyoqXHJcbiAqIEFuaXNhIFNjYW5zIEV4dGVuc2lvbiBmb3IgTWFuZ3lvbWlcclxuICogVXNlcyBNYWRhcmEgV29yZFByZXNzIFRoZW1lXHJcbiAqL1xyXG5cclxuY29uc3QgeyBjcmVhdGVNYWRhcmFTb3VyY2UgfSA9IHJlcXVpcmUoJy4uLy4uL2xpYi90aGVtZXMvTWFkYXJhL01hZGFyYUJhc2UnKTtcclxuXHJcbm1vZHVsZS5leHBvcnRzID0gY3JlYXRlTWFkYXJhU291cmNlKHtcclxuICAgIGJhc2VVcmw6ICdodHRwczovL2FuaXNhc2NhbnMuaW4nLFxyXG4gICAgbmFtZTogJ0FuaXNhIFNjYW5zJyxcclxuICAgIGlkOiAnYW5pc2FzY2FucycsXHJcblxyXG4gICAgLy8gRG9uJ3QgdXNlIEFKQVggZm9yIG1hbmdhIGxpc3RcclxuICAgIHVzZUxvYWRNb3JlUmVxdWVzdDogZmFsc2UsXHJcblxyXG4gICAgLy8gVXNlIG5ldyBjaGFwdGVyIGVuZHBvaW50XHJcbiAgICB1c2VOZXdDaGFwdGVyRW5kcG9pbnQ6IHRydWUsXHJcblxyXG4gICAgLy8gUmF0ZSBsaW1pdGluZ1xyXG4gICAgcmF0ZUxpbWl0OiA1MDAsXHJcblxyXG4gICAgdGFjaGl5b21pTmFtZXM6IFsnQW5pc2EgU2NhbnMnLCAnQW5pc2FTY2FucyddLFxyXG59KTtcclxuIl0sCiAgIm1hcHBpbmdzIjogIjs7Ozs7O0FBQUE7QUFBQSwyQkFBQUEsVUFBQUMsU0FBQTtBQWVBLGFBQVMsTUFBTSxJQUFJO0FBQ2YsYUFBTyxJQUFJLFFBQVEsYUFBVyxXQUFXLFNBQVMsRUFBRSxDQUFDO0FBQUEsSUFDekQ7QUFRQSxhQUFTLGNBQWMsTUFBTTtBQUN6QixhQUFPLEtBQUssVUFBVSxLQUFLLEVBQ3RCLFFBQVEsb0JBQW9CLEVBQUUsRUFDOUIsUUFBUSxTQUFTLEdBQUc7QUFBQSxJQUM3QjtBQVFBLGFBQVMsYUFBYSxNQUFNO0FBQ3hCLFlBQU0sa0JBQWtCLE9BQU8sY0FBYyxjQUFjLFlBQVk7QUFDdkUsVUFBSSxpQkFBaUI7QUFDakIsZUFBTyxnQkFBZ0IsSUFBSTtBQUFBLE1BQy9CO0FBRUEsWUFBTSxTQUFTLElBQUksVUFBVTtBQUM3QixhQUFPLE9BQU8sZ0JBQWdCLE1BQU0sV0FBVztBQUFBLElBQ25EO0FBUUEsYUFBUyxPQUFPLEtBQUssU0FBUztBQUMxQixVQUFJLENBQUM7QUFBSyxlQUFPO0FBQ2pCLFVBQUksSUFBSSxXQUFXLElBQUk7QUFBRyxlQUFPLFdBQVc7QUFDNUMsVUFBSSxJQUFJLFdBQVcsR0FBRztBQUFHLGVBQU8sVUFBVTtBQUMxQyxhQUFPO0FBQUEsSUFDWDtBQVNBLFFBQU0sa0JBQWtCO0FBQUEsTUFDcEI7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsSUFDSjtBQU9BLGFBQVMsUUFBUSxLQUFLO0FBQ2xCLFlBQU0sUUFBUSxJQUFJLFlBQVk7QUFDOUIsYUFBTyxnQkFBZ0IsS0FBSyxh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a0JBQU0sTUFBTSxpQkFBaUIsR0FBRztBQUNoQyxnQkFBSSxPQUFPLENBQUMsSUFBSSxTQUFTLE1BQU0sS0FBSyxDQUFDLElBQUksU0FBUyxNQUFNLEtBQUssQ0FBQyxJQUFJLFNBQVMsUUFBUSxHQUFHO0FBQ2xGLG9CQUFNLEtBQUssSUFBSSxLQUFLLENBQUM7QUFBQSxZQUN6QjtBQUFBLFVBQ0o7QUFFQSxpQkFBTztBQUFBLFFBQ1g7QUFBQSxNQUNKO0FBQUEsSUFDSjtBQUVBLElBQUFELFFBQU8sVUFBVSxFQUFFLG9CQUFBQyxxQkFBb0IsbUJBQW1CLGdCQUFnQjtBQUFBO0FBQUE7OztBQzlqQjFFLElBQU0sRUFBRSxtQkFBbUIsSUFBSTtBQUUvQixPQUFPLFVBQVUsbUJBQW1CO0FBQUEsRUFDaEMsU0FBUztBQUFBLEVBQ1QsTUFBTTtBQUFBLEVBQ04sSUFBSTtBQUFBO0FBQUEsRUFHSixvQkFBb0I7QUFBQTtBQUFBLEVBR3BCLHVCQUF1QjtBQUFBO0FBQUEsRUFHdkIsV0FBVztBQUFBLEVBRVgsZ0JBQWdCLENBQUMsZUFBZSxZQUFZO0FBQ2hELENBQUM7IiwKICAibmFtZXMiOiBbImV4cG9ydHMiLCAibW9kdWxlIiwgImV4cG9ydHMiLCAibW9kdWxlIiwgImNyZWF0ZU1hZGFyYVNvdXJjZSJdCn0K
