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

// sources/manhuaus/source.js
var { createMadaraSource } = require_MadaraBase();
module.exports = createMadaraSource({
  baseUrl: "https://manhuaus.org",
  name: "ManhuaUS",
  id: "manhuaus",
  // Rate limiting
  rateLimit: 300,
  // Path configuration
  mangaSubString: "manga",
  // Use new chapter endpoint
  useNewChapterEndpoint: true,
  // Tachiyomi source names this extension maps to
  tachiyomiNames: ["ManhuaUS"]
});
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZS5qcyIsICIuLi8uLi9saWIvdGhlbWVzL01hZGFyYS9NYWRhcmFCYXNlLmpzIiwgIi4uLy4uL3NvdXJjZXMvbWFuaHVhdXMvc291cmNlLmpzIl0sCiAgInNvdXJjZXNDb250ZW50IjogWyIvKipcclxuICogQGZpbGVvdmVydmlldyBDb3JlIHV0aWxpdGllcyBzaGFyZWQgYWNyb3NzIGFsbCBleHRlbnNpb25zLlxyXG4gKiBUaGVzZSBhcmUgdHJ1bHkgY29tbW9uIGhlbHBlcnMgLSBOT1QgdGhlIG1haW4gZXh0ZW5zaW9uIGxvZ2ljLlxyXG4gKiBFYWNoIGV4dGVuc2lvbiBpbXBsZW1lbnRzIGl0cyBvd24gbWV0aG9kcywgaW1wb3J0aW5nIHV0aWxpdGllcyBhcyBuZWVkZWQuXHJcbiAqL1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIFV0aWxpdHkgRnVuY3Rpb25zIChjYW4gYmUgaW1wb3J0ZWQgYnkgZXh0ZW5zaW9ucylcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogRGVsYXkgZXhlY3V0aW9uIGZvciBzcGVjaWZpZWQgbWlsbGlzZWNvbmRzLlxyXG4gKiBAcGFyYW0ge251bWJlcn0gbXMgLSBNaWxsaXNlY29uZHMgdG8gd2FpdFxyXG4gKiBAcmV0dXJucyB7UHJvbWlzZTx2b2lkPn1cclxuICovXHJcbmZ1bmN0aW9uIGRlbGF5KG1zKSB7XHJcbiAgICByZXR1cm4gbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIG1zKSk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBOb3JtYWxpemUgZGlhY3JpdGljcyBpbiBzbHVncyAoXHUwMEU0XHUyMTkyYSwgXHUwMEY2XHUyMTkybywgXHUwMEZDXHUyMTkydSwgZXRjLilcclxuICogRml4ZXMgYnJva2VuIHNsdWdzIHdoZXJlIHNwZWNpYWwgY2hhcmFjdGVycyBhcmUgc3RyaXBwZWQgaW5zdGVhZCBvZiBub3JtYWxpemVkLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gc2x1ZyAtIFJhdyBzbHVnXHJcbiAqIEByZXR1cm5zIHtzdHJpbmd9IC0gTm9ybWFsaXplZCBzbHVnXHJcbiAqL1xyXG5mdW5jdGlvbiBub3JtYWxpemVTbHVnKHNsdWcpIHtcclxuICAgIHJldHVybiBzbHVnLm5vcm1hbGl6ZSgnTkZEJylcclxuICAgICAgICAucmVwbGFjZSgvW1xcdTAzMDAtXFx1MDM2Zl0vZywgJycpIC8vIFJlbW92ZSBkaWFjcml0aWNhbCBtYXJrc1xyXG4gICAgICAgIC5yZXBsYWNlKC9bXHUyMDE0XHUyMDEzXS9nLCAnLScpOyAvLyBIYW5kbGUgZW0tZGFzaC9lbi1kYXNoXHJcbn1cclxuXHJcbi8qKlxyXG4gKiBQYXJzZSBIVE1MIHN0cmluZyBpbnRvIGEgRE9NIGRvY3VtZW50LlxyXG4gKiBVc2VzIHNhbmRib3gtcHJvdmlkZWQgcGFyc2VIVE1MIG9yIGZhbGxzIGJhY2sgdG8gRE9NUGFyc2VyLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gaHRtbCAtIEhUTUwgc3RyaW5nIHRvIHBhcnNlXHJcbiAqIEByZXR1cm5zIHtEb2N1bWVudH1cclxuICovXHJcbmZ1bmN0aW9uIHBhcnNlSFRNTERvYyhodG1sKSB7XHJcbiAgICBjb25zdCBnbG9iYWxQYXJzZUhUTUwgPSB0eXBlb2YgcGFyc2VIVE1MICE9PSAndW5kZWZpbmVkJyA/IHBhcnNlSFRNTCA6IG51bGw7XHJcbiAgICBpZiAoZ2xvYmFsUGFyc2VIVE1MKSB7XHJcbiAgICAgICAgcmV0dXJuIGdsb2JhbFBhcnNlSFRNTChodG1sKTtcclxuICAgIH1cclxuICAgIC8vIEZhbGxiYWNrIGZvciBub24tc2FuZGJveGVkIGVudmlyb25tZW50cyAoZGV2ZWxvcG1lbnQpXHJcbiAgICBjb25zdCBwYXJzZXIgPSBuZXcgRE9NUGFyc2VyKCk7XHJcbiAgICByZXR1cm4gcGFyc2VyLnBhcnNlRnJvbVN0cmluZyhodG1sLCAndGV4dC9odG1sJyk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBGaXggcHJvdG9jb2wtcmVsYXRpdmUgb3IgcmVsYXRpdmUgVVJMcy5cclxuICogQHBhcmFtIHtzdHJpbmd9IHVybCAtIFVSTCB0byBmaXhcclxuICogQHBhcmFtIHtzdHJpbmd9IGJhc2VVcmwgLSBCYXNlIFVSTCBmb3IgcmVsYXRpdmUgcGF0aHNcclxuICogQHJldHVybnMge3N0cmluZ31cclxuICovXHJcbmZ1bmN0aW9uIGZpeFVybCh1cmwsIGJhc2VVcmwpIHtcclxuICAgIGlmICghdXJsKSByZXR1cm4gJyc7XHJcbiAgICBpZiAodXJsLnN0YXJ0c1dpdGgoJy8vJykpIHJldHVybiAnaHR0cHM6JyArIHVybDtcclxuICAgIGlmICh1cmwuc3RhcnRzV2l0aCgnLycpKSByZXR1cm4gYmFzZVVybCArIHVybDtcclxuICAgIHJldHVybiB1cmw7XHJcbn1cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBBZCBGaWx0ZXJpbmcgUGF0dGVybnNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogQ29tbW9uIGFkIG5ldHdvcmsgVVJMIHBhdHRlcm5zIHRvIGZpbHRlciBvdXQuXHJcbiAqL1xyXG5jb25zdCBBRF9VUkxfUEFUVEVSTlMgPSBbXHJcbiAgICAnZG91YmxlY2xpY2snLFxyXG4gICAgJ2dvb2dsZXN5bmRpY2F0aW9uJyxcclxuICAgICdhZHNlcnZpY2UnLFxyXG4gICAgJ2FtYXpvbi1hZHN5c3RlbScsXHJcbiAgICAnYWRzLicsXHJcbiAgICAnYmFubmVyJyxcclxuICAgICdzb3VsbWF0ZScsXHJcbiAgICAnd2Vibm92ZWwnLFxyXG4gICAgJ2RhdGluZycsXHJcbiAgICAnYmV0dGluZycsXHJcbiAgICAnY2FzaW5vJyxcclxuXTtcclxuXHJcbi8qKlxyXG4gKiBDaGVjayBpZiBVUkwgaXMgbGlrZWx5IGFuIGFkLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gdXJsIC0gVVJMIHRvIGNoZWNrXHJcbiAqIEByZXR1cm5zIHtib29sZWFufVxyXG4gKi9cclxuZnVuY3Rpb24gaXNBZFVybCh1cmwpIHtcclxuICAgIGNvbnN0IGxvd2VyID0gdXJsLnRvTG93ZXJDYXNlKCk7XHJcbiAgICByZXR1cm4gQURfVVJMX1BBVFRFUk5TLnNvbWUocGF0dGVybiA9PiBsb3dlci5pbmNsdWRlcyhwYXR0ZXJuKSk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBDb21tb24gYWQtcmVsYXRlZCBIVE1MIGNvbnRlbnQgcGF0dGVybnMuXHJcbiAqL1xyXG5jb25zdCBBRF9DT05URU5UX1BBVFRFUk5TID0gW1xyXG4gICAgJ2FkdmVydGlzZW1lbnQnLFxyXG4gICAgJ3Nwb25zb3InLFxyXG4gICAgJ3Byb21vdGVkJyxcclxuICAgICdzb3VsbWF0ZScsXHJcbiAgICAnZGF0aW5nJyxcclxuXTtcclxuXHJcbi8qKlxyXG4gKiBDaGVjayBpZiBlbGVtZW50IGlzIGxpa2VseSBhbiBhZCBiYXNlZCBvbiBjb250ZW50L2NsYXNzLlxyXG4gKiBAcGFyYW0ge0VsZW1lbnR9IGVsIC0gRWxlbWVudCB0byBjaGVja1xyXG4gKiBAcmV0dXJucyB7Ym9vbGVhbn1cclxuICovXHJcbmZ1bmN0aW9uIGlzQWRFbGVtZW50KGVsKSB7XHJcbiAgICBjb25zdCBodG1sID0gZWwuaW5uZXJIVE1MPy50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG4gICAgY29uc3QgY2xhc3NOYW1lID0gZWwuY2xhc3NOYW1lPy50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG5cclxuICAgIGlmIChjbGFzc05hbWUuaW5jbHVkZXMoJ2FkJykpIHJldHVybiB0cnVlO1xyXG4gICAgcmV0dXJuIEFEX0NPTlRFTlRfUEFUVEVSTlMuc29tZShwYXR0ZXJuID0+IGh0bWwuaW5jbHVkZXMocGF0dGVybikpO1xyXG59XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gUmF0ZSBMaW1pdGluZ1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBDcmVhdGUgYSByYXRlIGxpbWl0ZXIgZm9yIGEgc291cmNlLlxyXG4gKiBAcGFyYW0ge251bWJlcn0gbWluSW50ZXJ2YWwgLSBNaW5pbXVtIG1pbGxpc2Vjb25kcyBiZXR3ZWVuIHJlcXVlc3RzXHJcbiAqIEByZXR1cm5zIHt7d2FpdDogKCkgPT4gUHJvbWlzZTx2b2lkPn19XHJcbiAqL1xyXG5mdW5jdGlvbiBjcmVhdGVSYXRlTGltaXRlcihtaW5JbnRlcnZhbCA9IDYwMCkge1xyXG4gICAgbGV0IGxhc3RSZXF1ZXN0VGltZSA9IDA7XHJcblxyXG4gICAgcmV0dXJuIHtcclxuICAgICAgICBhc3luYyB3YWl0KCkge1xyXG4gICAgICAgICAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xyXG4gICAgICAgICAgICBjb25zdCB0aW1lU2luY2VMYXN0ID0gbm93IC0gbGFzdFJlcXVlc3RUaW1lO1xyXG4gICAgICAgICAgICBpZiAodGltZVNpbmNlTGFzdCA8IG1pbkludGVydmFsKSB7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheShtaW5JbnRlcnZhbCAtIHRpbWVTaW5jZUxhc3QpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGxhc3RSZXF1ZXN0VGltZSA9IERhdGUubm93KCk7XHJcbiAgICAgICAgfVxyXG4gICAgfTtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIEV4cG9ydHNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuICAgIC8vIFV0aWxpdGllc1xyXG4gICAgZGVsYXksXHJcbiAgICBub3JtYWxpemVTbHVnLFxyXG4gICAgcGFyc2VIVE1MRG9jLFxyXG4gICAgZml4VXJsLFxyXG5cclxuICAgIC8vIEFkIGZpbHRlcmluZ1xyXG4gICAgQURfVVJMX1BBVFRFUk5TLFxyXG4gICAgQURfQ09OVEVOVF9QQVRURVJOUyxcclxuICAgIGlzQWRVcmwsXHJcbiAgICBpc0FkRWxlbWVudCxcclxuXHJcbiAgICAvLyBSYXRlIGxpbWl0aW5nXHJcbiAgICBjcmVhdGVSYXRlTGltaXRlcixcclxufTtcclxuIiwgIi8qKlxyXG4gKiBAZmlsZW92ZXJ2aWV3IE1hZGFyYSBUaGVtZSBGYWN0b3J5XHJcbiAqIENyZWF0ZXMgYSBjb21wbGV0ZSBzb3VyY2UgaW1wbGVtZW50YXRpb24gZnJvbSBhIHNpbXBsZSBjb25maWcuXHJcbiAqIE1hZGFyYSBpcyBhIHBvcHVsYXIgV29yZFByZXNzIHRoZW1lIHVzZWQgYnkgbWFueSBtYW5nYSBzaXRlcy5cclxuICogXHJcbiAqIFVzYWdlOlxyXG4gKiAgIGNvbnN0IGNvbmZpZyA9IHsgYmFzZVVybDogJ2h0dHBzOi8vbWFuaHVhdXMub3JnJywgbmFtZTogJ01hbmh1YVVTJywgLi4uIH07XHJcbiAqICAgbW9kdWxlLmV4cG9ydHMgPSBjcmVhdGVNYWRhcmFTb3VyY2UoY29uZmlnKTtcclxuICovXHJcblxyXG5jb25zdCB7IGRlbGF5LCBwYXJzZUhUTUxEb2MsIGZpeFVybCwgY3JlYXRlUmF0ZUxpbWl0ZXIgfSA9IHJlcXVpcmUoJy4uLy4uL2NvcmUvQmFzZVNvdXJjZScpO1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIERlZmF1bHQgQ29uZmlndXJhdGlvblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbmNvbnN0IERFRkFVTFRfQ09ORklHID0ge1xyXG4gICAgLy8gUmVxdWlyZWQgLSBtdXN0IGJlIG92ZXJyaWRkZW5cclxuICAgIGJhc2VVcmw6ICcnLFxyXG4gICAgbmFtZTogJ01hZGFyYScsXHJcbiAgICBpZDogJ21hZGFyYScsXHJcblxyXG4gICAgLy8gUmF0ZSBsaW1pdGluZ1xyXG4gICAgcmF0ZUxpbWl0OiAzMDAsXHJcblxyXG4gICAgLy8gUGF0aCBjb25maWd1cmF0aW9uc1xyXG4gICAgbWFuZ2FTdWJTdHJpbmc6ICdtYW5nYScsXHJcblxyXG4gICAgLy8gRGF0ZSBmb3JtYXQgcGF0dGVybiAoZm9yIHBhcnNpbmcgZGF0ZXMpXHJcbiAgICBkYXRlRm9ybWF0OiAnTU1NTSBkZCwgeXl5eScsXHJcblxyXG4gICAgLy8gV2hldGhlciB0byB1c2UgbmV3IGNoYXB0ZXIgQUpBWCBlbmRwb2ludFxyXG4gICAgdXNlTmV3Q2hhcHRlckVuZHBvaW50OiB0cnVlLFxyXG5cclxuICAgIC8vIEN1c3RvbSBBSkFYIGFjdGlvbiBmb3IgY2hhcHRlciBsaXN0IChzb21lIHNpdGVzIHVzZSAnYWpheF9jaGFwJyBpbnN0ZWFkIG9mICdtYW5nYV9nZXRfY2hhcHRlcnMnKVxyXG4gICAgY2hhcHRlckFqYXhBY3Rpb246ICdtYW5nYV9nZXRfY2hhcHRlcnMnLFxyXG5cclxuICAgIC8vIEZvcm0gcGFyYW1ldGVyIG5hbWUgZm9yIG1hbmdhIElEIChzb21lIHNpdGVzIHVzZSAncG9zdF9pZCcgaW5zdGVhZCBvZiAnbWFuZ2EnKVxyXG4gICAgY2hhcHRlckZvcm1QYXJhbTogJ21hbmdhJyxcclxuXHJcbiAgICAvLyBDdXN0b20gaGVhZGVycyBmb3Igc2l0ZXMgd2l0aCBhbnRpLWJvdCBwcm90ZWN0aW9uIChtZXJnZWQgd2l0aCBkZWZhdWx0cylcclxuICAgIGN1c3RvbUhlYWRlcnM6IHt9LFxyXG5cclxuICAgIC8vIFRhY2hpeW9taSBzb3VyY2UgbmFtZXMgdGhpcyBleHRlbnNpb24gbWFwcyB0b1xyXG4gICAgdGFjaGl5b21pTmFtZXM6IFtdLFxyXG59O1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIERlZmF1bHQgU2VsZWN0b3JzXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuY29uc3QgREVGQVVMVF9TRUxFQ1RPUlMgPSB7XHJcbiAgICAvLyBMaXN0IHBhZ2VzXHJcbiAgICBtYW5nYUl0ZW06ICdkaXYucGFnZS1pdGVtLWRldGFpbCwgLm1hbmdhX19pdGVtJyxcclxuICAgIG1hbmdhTGluazogJ2Rpdi5wb3N0LXRpdGxlIGEsIC5tYW5nYV9faXRlbSBhJyxcclxuICAgIG1hbmdhQ292ZXI6ICdpbWcnLFxyXG4gICAgbmV4dFBhZ2U6ICdkaXYubmF2LXByZXZpb3VzIGEsIGEubmV4dHBvc3RzbGluaywgbmF2Lm5hdmlnYXRpb24tYWpheCcsXHJcblxyXG4gICAgLy8gU2VhcmNoXHJcbiAgICBzZWFyY2hJdGVtOiAnZGl2LmMtdGFicy1pdGVtX19jb250ZW50LCAubWFuZ2FfX2l0ZW0nLFxyXG4gICAgc2VhcmNoTGluazogJ2Rpdi5wb3N0LXRpdGxlIGEnLFxyXG5cclxuICAgIC8vIERldGFpbHMgcGFnZVxyXG4gICAgZGV0YWlsVGl0bGU6ICdkaXYucG9zdC10aXRsZSBoMSwgZGl2LnBvc3QtdGl0bGUgaDMsICNtYW5nYS10aXRsZSBoMScsXHJcbiAgICBkZXRhaWxDb3ZlcjogJ2Rpdi5zdW1tYXJ5X2ltYWdlIGltZycsXHJcbiAgICBkZXRhaWxEZXNjcmlwdGlvbjogJ2Rpdi5kZXNjcmlwdGlvbi1zdW1tYXJ5IGRpdi5zdW1tYXJ5X19jb250ZW50LCBkaXYubWFuZ2EtZXhjZXJwdCcsXHJcbiAgICBkZXRhaWxBdXRob3I6ICdkaXYuYXV0aG9yLWNvbnRlbnQgYSwgZGl2Lm1hbmdhLWF1dGhvcnMgYScsXHJcbiAgICBkZXRhaWxBcnRpc3Q6ICdkaXYuYXJ0aXN0LWNvbnRlbnQgYScsXHJcbiAgICBkZXRhaWxTdGF0dXM6ICdkaXYuc3VtbWFyeS1jb250ZW50JyxcclxuICAgIGRldGFpbEdlbnJlczogJ2Rpdi5nZW5yZXMtY29udGVudCBhJyxcclxuICAgIGRldGFpbFRhZ3M6ICdkaXYudGFncy1jb250ZW50IGEnLFxyXG4gICAgLy8gTm90ZTogYWx0TmFtZSBhbmQgc2VyaWVzVHlwZSBhcmUgZm91bmQgdmlhIGN1c3RvbSBsb2dpYywgbm90IHNlbGVjdG9yc1xyXG5cclxuICAgIC8vIENoYXB0ZXIgbGlzdFxyXG4gICAgY2hhcHRlcnNIb2xkZXI6ICdkaXZbaWRePW1hbmdhLWNoYXB0ZXJzLWhvbGRlcl0nLFxyXG4gICAgY2hhcHRlckl0ZW06ICdsaS53cC1tYW5nYS1jaGFwdGVyJyxcclxuICAgIGNoYXB0ZXJMaW5rOiAnYScsXHJcbiAgICBjaGFwdGVyRGF0ZTogJ3NwYW4uY2hhcHRlci1yZWxlYXNlLWRhdGUsIHNwYW4uY2hhcHRlci1yZWxlYXNlLWRhdGUgaScsXHJcblxyXG4gICAgLy8gUmVhZGVyXHJcbiAgICBwYWdlQnJlYWs6ICdkaXYucGFnZS1icmVhayBpbWcsIGxpLmJsb2Nrcy1nYWxsZXJ5LWl0ZW0gaW1nLCAucmVhZGluZy1jb250ZW50IGltZycsXHJcbn07XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gU3RhdHVzIE1hcHBpbmdzXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuY29uc3QgU1RBVFVTX0NPTVBMRVRFRCA9IFsnY29tcGxldGVkJywgJ2NvbXBsZXRvJywgJ2NvbXBsZXRhZG8nLCAnY29uY2x1XHUwMEVEZG8nLCAnZmluYWxpemFkbycsICd0ZXJtaW5cdTAwRTknLCAnaG9cdTAwRTBuIHRoXHUwMEUwbmgnXTtcclxuY29uc3QgU1RBVFVTX09OR09JTkcgPSBbJ29uZ29pbmcnLCAnZW0gbGFuXHUwMEU3YW1lbnRvJywgJ2VuIGNvdXJzJywgJ3VwZGF0aW5nJywgJ2F0aXZvJywgJ2RldmFtIGVkaXlvcicsICdcdTAxMTFhbmcgdGlcdTFFQkZuIGhcdTAwRTBuaCddO1xyXG5jb25zdCBTVEFUVVNfSElBVFVTID0gWydvbiBob2xkJywgJ3BhdXNhZG8nLCAnZW4gZXNwZXJhJywgJ2Jla2xlbWVkZScsICdcdTAxMTFhbmcgY2hcdTFFREQnXTtcclxuY29uc3QgU1RBVFVTX0NBTkNFTExFRCA9IFsnY2FuY2VsZWQnLCAnY2FuY2VsbGVkJywgJ2NhbmNlbGFkbycsICdpcHRhbCBlZGlsZGknLCAnXHUwMTExXHUwMEUzIGhcdTFFRTd5J107XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gRGVmYXVsdCBIZWFkZXJzXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuY29uc3QgREVGQVVMVF9IRUFERVJTID0ge1xyXG4gICAgJ1VzZXItQWdlbnQnOiAnTW96aWxsYS81LjAgKFdpbmRvd3MgTlQgMTAuMDsgV2luNjQ7IHg2NCkgQXBwbGVXZWJLaXQvNTM3LjM2IChLSFRNTCwgbGlrZSBHZWNrbykgQ2hyb21lLzEyMC4wLjAuMCBTYWZhcmkvNTM3LjM2JyxcclxuICAgICdBY2NlcHQnOiAndGV4dC9odG1sLGFwcGxpY2F0aW9uL3hodG1sK3htbCxhcHBsaWNhdGlvbi94bWw7cT0wLjksaW1hZ2Uvd2VicCwqLyo7cT0wLjgnLFxyXG4gICAgJ0FjY2VwdC1MYW5ndWFnZSc6ICdlbi1VUyxlbjtxPTAuNScsXHJcbn07XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gRmFjdG9yeSBGdW5jdGlvblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBDcmVhdGUgYSBjb21wbGV0ZSBNYWRhcmEgc291cmNlIGZyb20gY29uZmlnLlxyXG4gKiBAcGFyYW0ge09iamVjdH0gY29uZmlnIC0gU291cmNlIGNvbmZpZ3VyYXRpb25cclxuICogQHJldHVybnMge09iamVjdH0gLSBDb21wbGV0ZSBzb3VyY2UgaW1wbGVtZW50YXRpb25cclxuICovXHJcbmZ1bmN0aW9uIGNyZWF0ZU1hZGFyYVNvdXJjZShjb25maWcpIHtcclxuICAgIGNvbnN0IGNmZyA9IHsgLi4uREVGQVVMVF9DT05GSUcsIC4uLmNvbmZpZyB9O1xyXG4gICAgY29uc3Qgc2VsZWN0b3JzID0geyAuLi5ERUZBVUxUX1NFTEVDVE9SUywgLi4uY29uZmlnLnNlbGVjdG9ycyB9O1xyXG4gICAgY29uc3QgcmF0ZUxpbWl0ZXIgPSBjcmVhdGVSYXRlTGltaXRlcihjZmcucmF0ZUxpbWl0KTtcclxuXHJcbiAgICAvLyA9PT09PT09PT09IEhUVFAgQ2xpZW50IHdpdGggQ2xvdWRmbGFyZSBIYW5kbGluZyA9PT09PT09PT09XHJcbiAgICBhc3luYyBmdW5jdGlvbiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzID0gMiwgdXNlQnJvd3NlciA9IGZhbHNlKSB7XHJcbiAgICAgICAgYXdhaXQgcmF0ZUxpbWl0ZXIud2FpdCgpO1xyXG5cclxuICAgICAgICAvLyBVc2UgYnJvd3NlckZldGNoIGZvciBzaXRlcyB3aXRoIENsb3VkZmxhcmUgcHJvdGVjdGlvblxyXG4gICAgICAgIGlmICh1c2VCcm93c2VyICYmIHR5cGVvZiBicm93c2VyRmV0Y2ggPT09ICdmdW5jdGlvbicpIHtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gVXNpbmcgYnJvd3NlckZldGNoIGZvcjpgLCB1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGJyb3dzZXJGZXRjaCh1cmwpO1xyXG4gICAgICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB0aHJvdyBuZXcgRXJyb3IoYEhUVFAgJHtyZXNwb25zZS5zdGF0dXN9OiBicm93c2VyRmV0Y2ggZmFpbGVkYCk7XHJcbiAgICAgICAgICAgIHJldHVybiByZXNwb25zZS50ZXh0KCk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGZldGNoKHVybCwge1xyXG4gICAgICAgICAgICAgICAgaGVhZGVyczoge1xyXG4gICAgICAgICAgICAgICAgICAgIC4uLkRFRkFVTFRfSEVBREVSUyxcclxuICAgICAgICAgICAgICAgICAgICAnUmVmZXJlcic6IGNmZy5iYXNlVXJsICsgJy8nLFxyXG4gICAgICAgICAgICAgICAgICAgIC4uLmNmZy5jdXN0b21IZWFkZXJzLFxyXG4gICAgICAgICAgICAgICAgfSxcclxuICAgICAgICAgICAgfSk7XHJcblxyXG4gICAgICAgICAgICBpZiAocmVzcG9uc2Uuc3RhdHVzID09PSA0MjkpIHtcclxuICAgICAgICAgICAgICAgIGlmIChyZXRyaWVzID4gMCkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnNvbGUud2FybihgWyR7Y2ZnLm5hbWV9XSBSYXRlIGxpbWl0ZWQsIHdhaXRpbmcuLi5gKTtcclxuICAgICAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSgyMDAwICsgTWF0aC5yYW5kb20oKSAqIDEwMDApO1xyXG4gICAgICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0hUVFAgNDI5OiBSYXRlIExpbWl0IEV4Y2VlZGVkJyk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vIEhhbmRsZSBDbG91ZGZsYXJlIGNoYWxsZW5nZXNcclxuICAgICAgICAgICAgaWYgKHJlc3BvbnNlLnN0YXR1cyA9PT0gNTIyIHx8IHJlc3BvbnNlLnN0YXR1cyA9PT0gNDAzIHx8IHJlc3BvbnNlLnN0YXR1cyA9PT0gNDAxIHx8IHJlc3BvbnNlLnN0YXR1cyA9PT0gNTAzKSB7XHJcbiAgICAgICAgICAgICAgICBsZXQgYm9keSA9ICcnO1xyXG4gICAgICAgICAgICAgICAgdHJ5IHsgYm9keSA9IGF3YWl0IHJlc3BvbnNlLnRleHQoKTsgfSBjYXRjaCB7IH1cclxuXHJcbiAgICAgICAgICAgICAgICBpZiAoYm9keS5pbmNsdWRlcygnY2YtYnJvd3Nlci12ZXJpZmljYXRpb24nKSB8fCBib2R5LmluY2x1ZGVzKCdKdXN0IGEgbW9tZW50JykgfHwgcmVzcG9uc2Uuc3RhdHVzID09PSA1MjIpIHtcclxuICAgICAgICAgICAgICAgICAgICAvLyBUcnkgYnJvd3NlckZldGNoIGZpcnN0IChzaGFyZXMgY29va2llcylcclxuICAgICAgICAgICAgICAgICAgICBpZiAodHlwZW9mIGJyb3dzZXJGZXRjaCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBDbG91ZGZsYXJlIGRldGVjdGVkLCB1c2luZyBicm93c2VyRmV0Y2guLi5gKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMsIHRydWUpO1xyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgICAgICAvLyBUcnkgcmVxdWVzdENsb3VkZmxhcmVTZXNzaW9uIGFzIGZhbGxiYWNrXHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKHR5cGVvZiByZXF1ZXN0Q2xvdWRmbGFyZVNlc3Npb24gPT09ICdmdW5jdGlvbicpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gUmVxdWVzdGluZyBDbG91ZGZsYXJlIHNlc3Npb24uLi5gKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgcmVzdWx0ID0gYXdhaXQgcmVxdWVzdENsb3VkZmxhcmVTZXNzaW9uKHVybCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGlmIChyZXN1bHQuc3VjY2Vzcykge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgYXdhaXQgZGVsYXkoNTAwKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c306IENsb3VkZmxhcmUgb3Igc2VydmVyIGVycm9yYCk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGlmICghcmVzcG9uc2Uub2spIHtcclxuICAgICAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c30gZmV0Y2hpbmcgJHt1cmx9YCk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIHJldHVybiByZXNwb25zZS50ZXh0KCk7XHJcbiAgICAgICAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgICAgICAgICAgLy8gSWYgY29ubmVjdGlvbiBmYWlscywgdHJ5IGJyb3dzZXJGZXRjaFxyXG4gICAgICAgICAgICBpZiAocmV0cmllcyA+IDAgJiYgdHlwZW9mIGJyb3dzZXJGZXRjaCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgICAgICAgICAgY29uc29sZS5sb2coYFske2NmZy5uYW1lfV0gQ29ubmVjdGlvbiBlcnJvciwgdHJ5aW5nIGJyb3dzZXJGZXRjaDpgLCBlcnJvci5tZXNzYWdlKTtcclxuICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSwgdHJ1ZSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgaWYgKHJldHJpZXMgPiAwKSB7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSgxMDAwKTtcclxuICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgdGhyb3cgZXJyb3I7XHJcbiAgICAgICAgfVxyXG4gICAgfVxyXG5cclxuICAgIGFzeW5jIGZ1bmN0aW9uIHBvc3RSZXF1ZXN0KHVybCwgZm9ybURhdGEsIHJldHJpZXMgPSAyKSB7XHJcbiAgICAgICAgYXdhaXQgcmF0ZUxpbWl0ZXIud2FpdCgpO1xyXG5cclxuICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGZldGNoKHVybCwge1xyXG4gICAgICAgICAgICAgICAgbWV0aG9kOiAnUE9TVCcsXHJcbiAgICAgICAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgICAgICAgICAgLi4uREVGQVVMVF9IRUFERVJTLFxyXG4gICAgICAgICAgICAgICAgICAgICdSZWZlcmVyJzogY2ZnLmJhc2VVcmwgKyAnLycsXHJcbiAgICAgICAgICAgICAgICAgICAgJ1gtUmVxdWVzdGVkLVdpdGgnOiAnWE1MSHR0cFJlcXVlc3QnLFxyXG4gICAgICAgICAgICAgICAgICAgICdDb250ZW50LVR5cGUnOiAnYXBwbGljYXRpb24veC13d3ctZm9ybS11cmxlbmNvZGVkJyxcclxuICAgICAgICAgICAgICAgICAgICAuLi5jZmcuY3VzdG9tSGVhZGVycyxcclxuICAgICAgICAgICAgICAgIH0sXHJcbiAgICAgICAgICAgICAgICBib2R5OiBmb3JtRGF0YSxcclxuICAgICAgICAgICAgfSk7XHJcblxyXG4gICAgICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XHJcbiAgICAgICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoYEhUVFAgJHtyZXNwb25zZS5zdGF0dXN9YCk7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIHJldHVybiByZXNwb25zZS50ZXh0KCk7XHJcbiAgICAgICAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgICAgICAgICAgaWYgKHJldHJpZXMgPiAwKSB7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSgxMDAwKTtcclxuICAgICAgICAgICAgICAgIHJldHVybiBwb3N0UmVxdWVzdCh1cmwsIGZvcm1EYXRhLCByZXRyaWVzIC0gMSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgdGhyb3cgZXJyb3I7XHJcbiAgICAgICAgfVxyXG4gICAgfVxyXG5cclxuICAgIC8vID09PT09PT09PT0gUGFyc2luZyBIZWxwZXJzID09PT09PT09PT1cclxuICAgIGZ1bmN0aW9uIGltYWdlRnJvbUVsZW1lbnQoZWxlbWVudCkge1xyXG4gICAgICAgIGlmICghZWxlbWVudCkgcmV0dXJuIG51bGw7XHJcblxyXG4gICAgICAgIC8vIFRyeSBtdWx0aXBsZSBtZXRob2RzIHRvIGdldCB0aGUgYWN0dWFsIGltYWdlIFVSTFxyXG4gICAgICAgIC8vIFVzZSBkaXJlY3QgcHJvcGVydHkgYWNjZXNzIGZpcnN0IChsaWtlIE1hbmdhQm94IHRoZW1lKSwgdGhlbiBnZXRBdHRyaWJ1dGVcclxuXHJcbiAgICAgICAgLy8gQ2hlY2sgZGF0YS1zcmMgYXR0cmlidXRlIChsYXp5IGxvYWRpbmcpIC0gYm90aCB2aWEgcHJvcGVydHkgYW5kIGdldEF0dHJpYnV0ZVxyXG4gICAgICAgIGxldCBzcmMgPSBlbGVtZW50LmRhdGFzZXQ/LnNyYyB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKTtcclxuICAgICAgICBpZiAoc3JjICYmICFzcmMuaW5jbHVkZXMoJ2RmbGF6eScpICYmICFzcmMuaW5jbHVkZXMoJ3BsYWNlaG9sZGVyJykgJiYgIXNyYy5pbmNsdWRlcygnL3RoZW1lcy9tYWRhcmEvaW1hZ2VzLycpKSB7XHJcbiAgICAgICAgICAgIHJldHVybiBzcmM7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICAvLyBDaGVjayBkYXRhLWxhenktc3JjXHJcbiAgICAgICAgc3JjID0gZWxlbWVudC5kYXRhc2V0Py5sYXp5U3JjIHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdkYXRhLWxhenktc3JjJyk7XHJcbiAgICAgICAgaWYgKHNyYyAmJiAhc3JjLmluY2x1ZGVzKCdkZmxhenknKSAmJiAhc3JjLmluY2x1ZGVzKCdwbGFjZWhvbGRlcicpICYmICFzcmMuaW5jbHVkZXMoJy90aGVtZXMvbWFkYXJhL2ltYWdlcy8nKSkge1xyXG4gICAgICAgICAgICByZXR1cm4gc3JjO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgLy8gQ2hlY2sgZGF0YS1zcmNzZXQgb3Igc3Jjc2V0IC0gZ2V0IHRoZSBmaXJzdCBVUkwgKHNtYWxsZXIsIGZhc3RlcilcclxuICAgICAgICBjb25zdCBzcmNzZXQgPSBlbGVtZW50LmRhdGFzZXQ/LnNyY3NldCB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZSgnZGF0YS1zcmNzZXQnKSB8fCBlbGVtZW50LmdldEF0dHJpYnV0ZSgnc3Jjc2V0Jyk7XHJcbiAgICAgICAgaWYgKHNyY3NldCkge1xyXG4gICAgICAgICAgICBjb25zdCBmaXJzdFVybCA9IHNyY3NldC5zcGxpdCgnLCcpWzBdLnRyaW0oKS5zcGxpdCgnICcpWzBdO1xyXG4gICAgICAgICAgICBpZiAoZmlyc3RVcmwgJiYgZmlyc3RVcmwuc3RhcnRzV2l0aCgnaHR0cCcpICYmICFmaXJzdFVybC5pbmNsdWRlcygnZGZsYXp5JykpIHtcclxuICAgICAgICAgICAgICAgIHJldHVybiBmaXJzdFVybDtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgLy8gQ2hlY2sgZGF0YS1jZnNyYyAoQ2xvdWRmbGFyZSlcclxuICAgICAgICBzcmMgPSBlbGVtZW50LmRhdGFzZXQ/LmNmc3JjIHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdkYXRhLWNmc3JjJyk7XHJcbiAgICAgICAgaWYgKHNyYyAmJiAhc3JjLmluY2x1ZGVzKCdkZmxhenknKSAmJiAhc3JjLmluY2x1ZGVzKCdwbGFjZWhvbGRlcicpICYmICFzcmMuaW5jbHVkZXMoJy90aGVtZXMvbWFkYXJhL2ltYWdlcy8nKSkge1xyXG4gICAgICAgICAgICByZXR1cm4gc3JjO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgLy8gRmluYWxseSB0cnkgc3JjIC0gZGlyZWN0IHByb3BlcnR5IG9yIGdldEF0dHJpYnV0ZVxyXG4gICAgICAgIHNyYyA9IGVsZW1lbnQuc3JjIHx8IGVsZW1lbnQuZ2V0QXR0cmlidXRlKCdzcmMnKTtcclxuICAgICAgICBpZiAoc3JjICYmICFzcmMuaW5jbHVkZXMoJ2RmbGF6eScpICYmICFzcmMuaW5jbHVkZXMoJ3BsYWNlaG9sZGVyJykgJiYgIXNyYy5pbmNsdWRlcygnL3RoZW1lcy9tYWRhcmEvaW1hZ2VzLycpKSB7XHJcbiAgICAgICAgICAgIHJldHVybiBzcmM7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICByZXR1cm4gbnVsbDtcclxuICAgIH1cclxuXHJcbiAgICBmdW5jdGlvbiBwYXJzZVN0YXR1cyhzdGF0dXNUZXh0KSB7XHJcbiAgICAgICAgaWYgKCFzdGF0dXNUZXh0KSByZXR1cm4gJ3Vua25vd24nO1xyXG4gICAgICAgIGNvbnN0IHN0YXR1cyA9IHN0YXR1c1RleHQudG9Mb3dlckNhc2UoKS50cmltKCk7XHJcbiAgICAgICAgaWYgKFNUQVRVU19DT01QTEVURUQuc29tZShzID0+IHN0YXR1cy5pbmNsdWRlcyhzKSkpIHJldHVybiAnY29tcGxldGVkJztcclxuICAgICAgICBpZiAoU1RBVFVTX09OR09JTkcuc29tZShzID0+IHN0YXR1cy5pbmNsdWRlcyhzKSkpIHJldHVybiAnb25nb2luZyc7XHJcbiAgICAgICAgaWYgKFNUQVRVU19ISUFUVVMuc29tZShzID0+IHN0YXR1cy5pbmNsdWRlcyhzKSkpIHJldHVybiAnaGlhdHVzJztcclxuICAgICAgICBpZiAoU1RBVFVTX0NBTkNFTExFRC5zb21lKHMgPT4gc3RhdHVzLmluY2x1ZGVzKHMpKSkgcmV0dXJuICdjYW5jZWxsZWQnO1xyXG4gICAgICAgIHJldHVybiAndW5rbm93bic7XHJcbiAgICB9XHJcblxyXG4gICAgZnVuY3Rpb24gcGFyc2VSZWxhdGl2ZURhdGUoZGF0ZVN0cmluZykge1xyXG4gICAgICAgIGNvbnN0IG5vdyA9IERhdGUubm93KCk7XHJcbiAgICAgICAgY29uc3QgbWF0Y2ggPSBkYXRlU3RyaW5nLm1hdGNoKC8oXFxkKykvKTtcclxuICAgICAgICBpZiAoIW1hdGNoKSByZXR1cm4gbm93O1xyXG5cclxuICAgICAgICBjb25zdCBudW0gPSBwYXJzZUludChtYXRjaFsxXSwgMTApO1xyXG4gICAgICAgIGNvbnN0IHN0ciA9IGRhdGVTdHJpbmcudG9Mb3dlckNhc2UoKTtcclxuXHJcbiAgICAgICAgaWYgKHN0ci5pbmNsdWRlcygnc2Vjb25kJykpIHJldHVybiBub3cgLSBudW0gKiAxMDAwO1xyXG4gICAgICAgIGlmIChzdHIuaW5jbHVkZXMoJ21pbnV0ZScpIHx8IHN0ci5pbmNsdWRlcygnbWluJykpIHJldHVybiBub3cgLSBudW0gKiA2MCAqIDEwMDA7XHJcbiAgICAgICAgaWYgKHN0ci5pbmNsdWRlcygnaG91cicpKSByZXR1cm4gbm93IC0gbnVtICogNjAgKiA2MCAqIDEwMDA7XHJcbiAgICAgICAgaWYgKHN0ci5pbmNsdWRlcygnZGF5JykpIHJldHVybiBub3cgLSBudW0gKiAyNCAqIDYwICogNjAgKiAxMDAwO1xyXG4gICAgICAgIGlmIChzdHIuaW5jbHVkZXMoJ3dlZWsnKSkgcmV0dXJuIG5vdyAtIG51bSAqIDcgKiAyNCAqIDYwICogNjAgKiAxMDAwO1xyXG4gICAgICAgIGlmIChzdHIuaW5jbHVkZXMoJ21vbnRoJykpIHJldHVybiBub3cgLSBudW0gKiAzMCAqIDI0ICogNjAgKiA2MCAqIDEwMDA7XHJcbiAgICAgICAgaWYgKHN0ci5pbmNsdWRlcygneWVhcicpKSByZXR1cm4gbm93IC0gbnVtICogMzY1ICogMjQgKiA2MCAqIDYwICogMTAwMDtcclxuXHJcbiAgICAgICAgcmV0dXJuIG5vdztcclxuICAgIH1cclxuXHJcbiAgICBmdW5jdGlvbiBwYXJzZUNoYXB0ZXJEYXRlKGRhdGVUZXh0KSB7XHJcbiAgICAgICAgaWYgKCFkYXRlVGV4dCkgcmV0dXJuIERhdGUubm93KCk7XHJcbiAgICAgICAgZGF0ZVRleHQgPSBkYXRlVGV4dC50cmltKCk7XHJcblxyXG4gICAgICAgIGlmIChkYXRlVGV4dC50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKCdhZ28nKSkgcmV0dXJuIHBhcnNlUmVsYXRpdmVEYXRlKGRhdGVUZXh0KTtcclxuICAgICAgICBpZiAoZGF0ZVRleHQudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygneWVzdGVyZGF5JykpIHJldHVybiBEYXRlLm5vdygpIC0gMjQgKiA2MCAqIDYwICogMTAwMDtcclxuICAgICAgICBpZiAoZGF0ZVRleHQudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygndG9kYXknKSkgcmV0dXJuIERhdGUubm93KCk7XHJcblxyXG4gICAgICAgIGNvbnN0IHBhcnNlZCA9IERhdGUucGFyc2UoZGF0ZVRleHQpO1xyXG4gICAgICAgIHJldHVybiBpc05hTihwYXJzZWQpID8gRGF0ZS5ub3coKSA6IHBhcnNlZDtcclxuICAgIH1cclxuXHJcbiAgICBmdW5jdGlvbiBleHRyYWN0U2x1Zyh1cmwpIHtcclxuICAgICAgICBjb25zdCBtYXRjaCA9IHVybC5tYXRjaChuZXcgUmVnRXhwKGAvJHtjZmcubWFuZ2FTdWJTdHJpbmd9LyhbXi9dKylgKSk7XHJcbiAgICAgICAgcmV0dXJuIG1hdGNoID8gbWF0Y2hbMV0ucmVwbGFjZSgvXFwvJC8sICcnKSA6IG51bGw7XHJcbiAgICB9XHJcblxyXG4gICAgZnVuY3Rpb24gcGFyc2VNYW5nYUxpc3QoZG9jLCBpdGVtU2VsZWN0b3IsIGxpbmtTZWxlY3Rvcikge1xyXG4gICAgICAgIGNvbnN0IGl0ZW1zID0gW107XHJcbiAgICAgICAgY29uc3QgbWFuZ2FJdGVtcyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKGl0ZW1TZWxlY3Rvcik7XHJcblxyXG4gICAgICAgIGZvciAoY29uc3QgaXRlbSBvZiBtYW5nYUl0ZW1zKSB7XHJcbiAgICAgICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCB0aXRsZUxpbmsgPSBpdGVtLnF1ZXJ5U2VsZWN0b3IobGlua1NlbGVjdG9yKTtcclxuICAgICAgICAgICAgICAgIGlmICghdGl0bGVMaW5rKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgICAgICBjb25zdCB0aXRsZSA9IHRpdGxlTGluay50ZXh0Q29udGVudC50cmltKCk7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBtYW5nYVVybCA9IHRpdGxlTGluay5nZXRBdHRyaWJ1dGUoJ2hyZWYnKTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHNsdWcgPSBleHRyYWN0U2x1ZyhtYW5nYVVybCk7XHJcbiAgICAgICAgICAgICAgICBpZiAoIXNsdWcpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgICAgIC8vIExvb2sgZm9yIGltYWdlIC0gdHJ5IC5pdGVtLXRodW1iIGltZyBmaXJzdCwgdGhlbiBmYWxsYmFjayB0byBhbnkgaW1nXHJcbiAgICAgICAgICAgICAgICBsZXQgaW1nID0gaXRlbS5xdWVyeVNlbGVjdG9yKCcuaXRlbS10aHVtYiBpbWcsIC5jLWltYWdlLWhvdmVyIGltZycpO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFpbWcpIHtcclxuICAgICAgICAgICAgICAgICAgICBpbWcgPSBpdGVtLnF1ZXJ5U2VsZWN0b3IoJ2ltZycpO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgY29uc3QgY292ZXJVcmwgPSBpbWcgPyBpbWFnZUZyb21FbGVtZW50KGltZykgOiBudWxsO1xyXG5cclxuICAgICAgICAgICAgICAgIGl0ZW1zLnB1c2goe1xyXG4gICAgICAgICAgICAgICAgICAgIGlkOiBzbHVnLFxyXG4gICAgICAgICAgICAgICAgICAgIHRpdGxlLFxyXG4gICAgICAgICAgICAgICAgICAgIGNvdmVyVXJsOiBmaXhVcmwoY292ZXJVcmwsIGNmZy5iYXNlVXJsKSxcclxuICAgICAgICAgICAgICAgIH0pO1xyXG4gICAgICAgICAgICB9IGNhdGNoIHsgfVxyXG4gICAgICAgIH1cclxuICAgICAgICByZXR1cm4gaXRlbXM7XHJcbiAgICB9XHJcblxyXG4gICAgZnVuY3Rpb24gaGFzTmV4dFBhZ2UoZG9jKSB7XHJcbiAgICAgICAgcmV0dXJuICEhZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLm5leHRQYWdlKTtcclxuICAgIH1cclxuXHJcbiAgICAvLyA9PT09PT09PT09IFJldHVybiBTb3VyY2UgSW1wbGVtZW50YXRpb24gPT09PT09PT09PVxyXG4gICAgcmV0dXJuIHtcclxuICAgICAgICBnZXRUYWNoaXlvbWlTb3VyY2VOYW1lczogKCkgPT4gY2ZnLnRhY2hpeW9taU5hbWVzLmxlbmd0aCA/IGNmZy50YWNoaXlvbWlOYW1lcyA6IFtjZmcubmFtZV0sXHJcblxyXG4gICAgICAgIGdldEltYWdlSGVhZGVyczogKCkgPT4gKHtcclxuICAgICAgICAgICAgJ1JlZmVyZXInOiBjZmcuYmFzZVVybCArICcvJyxcclxuICAgICAgICAgICAgJ1VzZXItQWdlbnQnOiBERUZBVUxUX0hFQURFUlNbJ1VzZXItQWdlbnQnXSxcclxuICAgICAgICB9KSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0UG9wdWxhck1hbmdhKHBhZ2UpIHtcclxuICAgICAgICAgICAgY29uc3QgcGFnZVN0ciA9IHBhZ2UgPT09IDEgPyAnJyA6IGBwYWdlLyR7cGFnZX0vYDtcclxuICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7Y2ZnLmJhc2VVcmx9LyR7Y2ZnLm1hbmdhU3ViU3RyaW5nfS8ke3BhZ2VTdHJ9P21fb3JkZXJieT12aWV3c2A7XHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgICAgIG1hbmdhOiBwYXJzZU1hbmdhTGlzdChkb2MsIHNlbGVjdG9ycy5tYW5nYUl0ZW0sIHNlbGVjdG9ycy5tYW5nYUxpbmspLFxyXG4gICAgICAgICAgICAgICAgaGFzTmV4dFBhZ2U6IGhhc05leHRQYWdlKGRvYyksXHJcbiAgICAgICAgICAgIH07XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0TGF0ZXN0TWFuZ2EocGFnZSkge1xyXG4gICAgICAgICAgICBjb25zdCBwYWdlU3RyID0gcGFnZSA9PT0gMSA/ICcnIDogYHBhZ2UvJHtwYWdlfS9gO1xyXG4gICAgICAgICAgICBjb25zdCB1cmwgPSBgJHtjZmcuYmFzZVVybH0vJHtjZmcubWFuZ2FTdWJTdHJpbmd9LyR7cGFnZVN0cn0/bV9vcmRlcmJ5PWxhdGVzdGA7XHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgICAgIG1hbmdhOiBwYXJzZU1hbmdhTGlzdChkb2MsIHNlbGVjdG9ycy5tYW5nYUl0ZW0sIHNlbGVjdG9ycy5tYW5nYUxpbmspLFxyXG4gICAgICAgICAgICAgICAgaGFzTmV4dFBhZ2U6IGhhc05leHRQYWdlKGRvYyksXHJcbiAgICAgICAgICAgIH07XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgc2VhcmNoTWFuZ2EocXVlcnksIHBhZ2UpIHtcclxuICAgICAgICAgICAgY29uc3QgcGFnZVN0ciA9IHBhZ2UgPT09IDEgPyAnJyA6IGBwYWdlLyR7cGFnZX0vYDtcclxuICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7Y2ZnLmJhc2VVcmx9LyR7cGFnZVN0cn0/cz0ke2VuY29kZVVSSUNvbXBvbmVudChxdWVyeSl9JnBvc3RfdHlwZT13cC1tYW5nYWA7XHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgICAgIG1hbmdhOiBwYXJzZU1hbmdhTGlzdChkb2MsIHNlbGVjdG9ycy5zZWFyY2hJdGVtLCBzZWxlY3RvcnMuc2VhcmNoTGluayksXHJcbiAgICAgICAgICAgICAgICBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jKSxcclxuICAgICAgICAgICAgfTtcclxuICAgICAgICB9LFxyXG5cclxuICAgICAgICBhc3luYyBnZXRNYW5nYURldGFpbHMobWFuZ2FJZCkge1xyXG4gICAgICAgICAgICBjb25zdCB1cmwgPSBgJHtjZmcuYmFzZVVybH0vJHtjZmcubWFuZ2FTdWJTdHJpbmd9LyR7bWFuZ2FJZH0vYDtcclxuICAgICAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICAvLyBUaXRsZVxyXG4gICAgICAgICAgICBjb25zdCB0aXRsZUVsID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmRldGFpbFRpdGxlKTtcclxuICAgICAgICAgICAgY29uc3QgdGl0bGUgPSB0aXRsZUVsID8gdGl0bGVFbC50ZXh0Q29udGVudC50cmltKCkgOiBtYW5nYUlkO1xyXG5cclxuICAgICAgICAgICAgLy8gVGh1bWJuYWlsXHJcbiAgICAgICAgICAgIGNvbnN0IHRodW1iRWwgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuZGV0YWlsQ292ZXIpO1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBDb3ZlciBzZWxlY3RvcjogJHtzZWxlY3RvcnMuZGV0YWlsQ292ZXJ9YCk7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIENvdmVyIGVsZW1lbnQgZm91bmQ6YCwgISF0aHVtYkVsKTtcclxuICAgICAgICAgICAgaWYgKHRodW1iRWwpIHtcclxuICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbJHtjZmcubmFtZX1dIENvdmVyIGVsZW1lbnQgSFRNTDpgLCB0aHVtYkVsLm91dGVySFRNTD8uc3Vic3RyaW5nKDAsIDIwMCkpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGNvbnN0IHJhd1RodW1iID0gdGh1bWJFbCA/IGltYWdlRnJvbUVsZW1lbnQodGh1bWJFbCkgOiBudWxsO1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBSYXcgdGh1bWJuYWlsIGZyb20gaW1hZ2VGcm9tRWxlbWVudDpgLCByYXdUaHVtYik7XHJcbiAgICAgICAgICAgIGNvbnN0IHRodW1ibmFpbCA9IHJhd1RodW1iID8gZml4VXJsKHJhd1RodW1iLCBjZmcuYmFzZVVybCkgOiBudWxsO1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgWyR7Y2ZnLm5hbWV9XSBGaW5hbCB0aHVtYm5haWwgVVJMOmAsIHRodW1ibmFpbCk7XHJcblxyXG4gICAgICAgICAgICAvLyBEZXNjcmlwdGlvblxyXG4gICAgICAgICAgICBjb25zdCBkZXNjRWwgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuZGV0YWlsRGVzY3JpcHRpb24pO1xyXG4gICAgICAgICAgICBsZXQgZGVzY3JpcHRpb24gPSAnJztcclxuICAgICAgICAgICAgaWYgKGRlc2NFbCkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcGFyYWdyYXBocyA9IGRlc2NFbC5xdWVyeVNlbGVjdG9yQWxsKCdwJyk7XHJcbiAgICAgICAgICAgICAgICBpZiAocGFyYWdyYXBocy5sZW5ndGggPiAwKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgZGVzY3JpcHRpb24gPSBBcnJheS5mcm9tKHBhcmFncmFwaHMpLm1hcChwID0+IHAudGV4dENvbnRlbnQudHJpbSgpKS5qb2luKCdcXG5cXG4nKTtcclxuICAgICAgICAgICAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgICAgICAgICAgICAgZGVzY3JpcHRpb24gPSBkZXNjRWwudGV4dENvbnRlbnQudHJpbSgpO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBBdXRob3JcclxuICAgICAgICAgICAgY29uc3QgYXV0aG9yRWwgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuZGV0YWlsQXV0aG9yKTtcclxuICAgICAgICAgICAgY29uc3QgYXV0aG9yID0gYXV0aG9yRWwgPyBhdXRob3JFbC50ZXh0Q29udGVudC50cmltKCkgOiBudWxsO1xyXG5cclxuICAgICAgICAgICAgLy8gQXJ0aXN0XHJcbiAgICAgICAgICAgIGNvbnN0IGFydGlzdEVsID0gZG9jLnF1ZXJ5U2VsZWN0b3Ioc2VsZWN0b3JzLmRldGFpbEFydGlzdCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGFydGlzdCA9IGFydGlzdEVsID8gYXJ0aXN0RWwudGV4dENvbnRlbnQudHJpbSgpIDogbnVsbDtcclxuXHJcbiAgICAgICAgICAgIC8vIFN0YXR1c1xyXG4gICAgICAgICAgICBjb25zdCBzdGF0dXNFbCA9IGRvYy5xdWVyeVNlbGVjdG9yKHNlbGVjdG9ycy5kZXRhaWxTdGF0dXMpO1xyXG4gICAgICAgICAgICBjb25zdCBzdGF0dXMgPSBzdGF0dXNFbCA/IHBhcnNlU3RhdHVzKHN0YXR1c0VsLnRleHRDb250ZW50KSA6ICd1bmtub3duJztcclxuXHJcbiAgICAgICAgICAgIC8vIEdlbnJlc1xyXG4gICAgICAgICAgICBjb25zdCBnZW5yZUVscyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9ycy5kZXRhaWxHZW5yZXMpO1xyXG4gICAgICAgICAgICBjb25zdCBnZW5yZXMgPSBBcnJheS5mcm9tKGdlbnJlRWxzKS5tYXAoZWwgPT4gZWwudGV4dENvbnRlbnQudHJpbSgpKTtcclxuXHJcbiAgICAgICAgICAgIC8vIEFsdCB0aXRsZXMgLSBmaW5kIHVzaW5nIGN1c3RvbSBsb2dpYyBzaW5jZSA6Y29udGFpbnMoKSBpcyBub3QgdmFsaWQgQ1NTXHJcbiAgICAgICAgICAgIGxldCBhbHRUaXRsZXMgPSBbXTtcclxuICAgICAgICAgICAgY29uc3QgcG9zdENvbnRlbnRJdGVtcyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKCcucG9zdC1jb250ZW50X2l0ZW0nKTtcclxuICAgICAgICAgICAgZm9yIChjb25zdCBpdGVtIG9mIHBvc3RDb250ZW50SXRlbXMpIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IGhlYWRpbmcgPSBpdGVtLnF1ZXJ5U2VsZWN0b3IoJy5zdW1tYXJ5LWhlYWRpbmcsIGg1Jyk7XHJcbiAgICAgICAgICAgICAgICBpZiAoaGVhZGluZyAmJiBoZWFkaW5nLnRleHRDb250ZW50LnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoJ2FsdCcpKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgY29uc3QgY29udGVudCA9IGl0ZW0ucXVlcnlTZWxlY3RvcignLnN1bW1hcnktY29udGVudCcpO1xyXG4gICAgICAgICAgICAgICAgICAgIGlmIChjb250ZW50KSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGFsdFRpdGxlcyA9IFtjb250ZW50LnRleHRDb250ZW50LnRyaW0oKV07XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGJyZWFrO1xyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgICAgIGlkOiBtYW5nYUlkLFxyXG4gICAgICAgICAgICAgICAgdGl0bGUsXHJcbiAgICAgICAgICAgICAgICBjb3ZlclVybDogdGh1bWJuYWlsLFxyXG4gICAgICAgICAgICAgICAgZGVzY3JpcHRpb24sXHJcbiAgICAgICAgICAgICAgICBhdXRob3IsXHJcbiAgICAgICAgICAgICAgICBhcnRpc3QsXHJcbiAgICAgICAgICAgICAgICBzdGF0dXMsXHJcbiAgICAgICAgICAgICAgICBnZW5yZXMsXHJcbiAgICAgICAgICAgICAgICBhbHRUaXRsZXMsXHJcbiAgICAgICAgICAgICAgICB1cmwsXHJcbiAgICAgICAgICAgIH07XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0Q2hhcHRlckxpc3QobWFuZ2FJZCkge1xyXG4gICAgICAgICAgICBjb25zdCB1cmwgPSBgJHtjZmcuYmFzZVVybH0vJHtjZmcubWFuZ2FTdWJTdHJpbmd9LyR7bWFuZ2FJZH0vYDtcclxuICAgICAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICAvLyBDaGVjayBmb3IgQUpBWCBjaGFwdGVyIGxvYWRpbmdcclxuICAgICAgICAgICAgY29uc3QgY2hhcHRlcnNIb2xkZXIgPSBkb2MucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuY2hhcHRlcnNIb2xkZXIpO1xyXG4gICAgICAgICAgICBsZXQgY2hhcHRlckVsZW1lbnRzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoc2VsZWN0b3JzLmNoYXB0ZXJJdGVtKTtcclxuXHJcbiAgICAgICAgICAgIC8vIElmIG5vIGNoYXB0ZXJzIGZvdW5kLCB0cnkgQUpBWCBlbmRwb2ludFxyXG4gICAgICAgICAgICBpZiAoY2hhcHRlckVsZW1lbnRzLmxlbmd0aCA9PT0gMCAmJiBjaGFwdGVyc0hvbGRlcikge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgbWFuZ2FJZEF0dHIgPSBjaGFwdGVyc0hvbGRlci5nZXRBdHRyaWJ1dGUoJ2RhdGEtaWQnKTtcclxuXHJcbiAgICAgICAgICAgICAgICAvLyBUcnkgbmV3IEFKQVggZW5kcG9pbnQgZmlyc3RcclxuICAgICAgICAgICAgICAgIGlmIChjZmcudXNlTmV3Q2hhcHRlckVuZHBvaW50KSB7XHJcbiAgICAgICAgICAgICAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgYWpheFVybCA9IGAke2NmZy5iYXNlVXJsfS8ke2NmZy5tYW5nYVN1YlN0cmluZ30vJHttYW5nYUlkfS9hamF4L2NoYXB0ZXJzL2A7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGFqYXhIdG1sID0gYXdhaXQgcG9zdFJlcXVlc3QoYWpheFVybCwgJycpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBhamF4RG9jID0gcGFyc2VIVE1MRG9jKGFqYXhIdG1sKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY2hhcHRlckVsZW1lbnRzID0gYWpheERvYy5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9ycy5jaGFwdGVySXRlbSk7XHJcbiAgICAgICAgICAgICAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zb2xlLndhcm4oYFske2NmZy5uYW1lfV0gTmV3IGNoYXB0ZXIgZW5kcG9pbnQgZmFpbGVkOmAsIGUubWVzc2FnZSk7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgICAgIC8vIEZhbGwgYmFjayB0byBvbGQgYWRtaW4tYWpheC5waHAgZW5kcG9pbnRcclxuICAgICAgICAgICAgICAgIGlmIChjaGFwdGVyRWxlbWVudHMubGVuZ3RoID09PSAwICYmIG1hbmdhSWRBdHRyKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgZm9ybURhdGEgPSBgYWN0aW9uPSR7Y2ZnLmNoYXB0ZXJBamF4QWN0aW9ufSYke2NmZy5jaGFwdGVyRm9ybVBhcmFtfT0ke21hbmdhSWRBdHRyfWA7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGFqYXhVcmwgPSBgJHtjZmcuYmFzZVVybH0vd3AtYWRtaW4vYWRtaW4tYWpheC5waHBgO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBhamF4SHRtbCA9IGF3YWl0IHBvc3RSZXF1ZXN0KGFqYXhVcmwsIGZvcm1EYXRhKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgYWpheERvYyA9IHBhcnNlSFRNTERvYyhhamF4SHRtbCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJFbGVtZW50cyA9IGFqYXhEb2MucXVlcnlTZWxlY3RvckFsbChzZWxlY3RvcnMuY2hhcHRlckl0ZW0pO1xyXG4gICAgICAgICAgICAgICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc29sZS53YXJuKGBbJHtjZmcubmFtZX1dIE9sZCBjaGFwdGVyIGVuZHBvaW50IGZhaWxlZDpgLCBlLm1lc3NhZ2UpO1xyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgY29uc3QgY2hhcHRlcnMgPSBbXTtcclxuXHJcbiAgICAgICAgICAgIGZvciAoY29uc3QgZWxlbWVudCBvZiBjaGFwdGVyRWxlbWVudHMpIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IGxpbmtFbCA9IGVsZW1lbnQucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuY2hhcHRlckxpbmspO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFsaW5rRWwpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJVcmwgPSBsaW5rRWwuZ2V0QXR0cmlidXRlKCdocmVmJyk7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBjaGFwdGVyTmFtZSA9IGxpbmtFbC50ZXh0Q29udGVudC50cmltKCk7XHJcblxyXG4gICAgICAgICAgICAgICAgLy8gRXh0cmFjdCBjaGFwdGVyIHNsdWcgZnJvbSBVUkxcclxuICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJNYXRjaCA9IGNoYXB0ZXJVcmwubWF0Y2goL1xcLyhbXlxcL10rKVxcLz8kLyk7XHJcbiAgICAgICAgICAgICAgICBpZiAoIWNoYXB0ZXJNYXRjaCkgY29udGludWU7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBjaGFwdGVyU2x1ZyA9IGNoYXB0ZXJNYXRjaFsxXTtcclxuXHJcbiAgICAgICAgICAgICAgICAvLyBQYXJzZSBjaGFwdGVyIG51bWJlciAtIHRyeSBtdWx0aXBsZSBwYXR0ZXJuc1xyXG4gICAgICAgICAgICAgICAgbGV0IGNoYXB0ZXJOdW1iZXIgPSAwO1xyXG5cclxuICAgICAgICAgICAgICAgIC8vIFBhdHRlcm4gMTogXCJjaGFwdGVyIFhcIiBvciBcImNoLiBYXCIgb3IgXCJjaCBYXCJcclxuICAgICAgICAgICAgICAgIGxldCBudW1NYXRjaCA9IGNoYXB0ZXJOYW1lLm1hdGNoKC8oPzpjaGFwdGVyfGNoXFwuPylbLSBdPyhcXGQrKD86XFwuXFxkKyk/KS9pKTtcclxuICAgICAgICAgICAgICAgIGlmIChudW1NYXRjaCkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJOdW1iZXIgPSBwYXJzZUZsb2F0KG51bU1hdGNoWzFdKTtcclxuICAgICAgICAgICAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgICAgICAgICAgICAgLy8gUGF0dGVybiAyOiBUcnkgZXh0cmFjdGluZyBudW1iZXIgZnJvbSBVUkwgc2x1ZyAoZS5nLiwgXCJjaGFwdGVyLTIxOFwiKVxyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHNsdWdOdW1NYXRjaCA9IGNoYXB0ZXJTbHVnLm1hdGNoKC8oPzpjaGFwdGVyfGNofGVwfGVwaXNvZGUpWy0gXT8oXFxkKyg/OlxcLlxcZCspPykvaSk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKHNsdWdOdW1NYXRjaCkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjaGFwdGVyTnVtYmVyID0gcGFyc2VGbG9hdChzbHVnTnVtTWF0Y2hbMV0pO1xyXG4gICAgICAgICAgICAgICAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIC8vIFBhdHRlcm4gMzogSnVzdCBmaW5kIGFueSBudW1iZXIgaW4gdGhlIG5hbWVcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgYW55TnVtTWF0Y2ggPSBjaGFwdGVyTmFtZS5tYXRjaCgvKFxcZCsoPzpcXC5cXGQrKT8pLyk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGlmIChhbnlOdW1NYXRjaCkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgY2hhcHRlck51bWJlciA9IHBhcnNlRmxvYXQoYW55TnVtTWF0Y2hbMV0pO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgICAgIC8vIFBhcnNlIGRhdGVcclxuICAgICAgICAgICAgICAgIGNvbnN0IGRhdGVFbCA9IGVsZW1lbnQucXVlcnlTZWxlY3RvcihzZWxlY3RvcnMuY2hhcHRlckRhdGUpO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgZGF0ZVRleHQgPSBkYXRlRWwgPyBkYXRlRWwudGV4dENvbnRlbnQudHJpbSgpIDogbnVsbDtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHVwbG9hZERhdGUgPSBkYXRlVGV4dCA/IHBhcnNlQ2hhcHRlckRhdGUoZGF0ZVRleHQpIDogRGF0ZS5ub3coKTtcclxuXHJcbiAgICAgICAgICAgICAgICBjaGFwdGVycy5wdXNoKHtcclxuICAgICAgICAgICAgICAgICAgICBpZDogYCR7bWFuZ2FJZH0vJHtjaGFwdGVyU2x1Z31gLFxyXG4gICAgICAgICAgICAgICAgICAgIG5hbWU6IGNoYXB0ZXJOYW1lLFxyXG4gICAgICAgICAgICAgICAgICAgIGNoYXB0ZXJOdW1iZXIsXHJcbiAgICAgICAgICAgICAgICAgICAgdXBsb2FkRGF0ZSxcclxuICAgICAgICAgICAgICAgIH0pO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBTb3J0IGNoYXB0ZXJzIGJ5IG51bWJlciBkZXNjZW5kaW5nXHJcbiAgICAgICAgICAgIGNoYXB0ZXJzLnNvcnQoKGEsIGIpID0+IGIuY2hhcHRlck51bWJlciAtIGEuY2hhcHRlck51bWJlcik7XHJcblxyXG4gICAgICAgICAgICByZXR1cm4gY2hhcHRlcnM7XHJcbiAgICAgICAgfSxcclxuXHJcbiAgICAgICAgYXN5bmMgZ2V0Q2hhcHRlclBhZ2VzKGNoYXB0ZXJJZCkge1xyXG4gICAgICAgICAgICAvLyBjaGFwdGVySWQgZm9ybWF0OiBcIm1hbmdhLXNsdWcvY2hhcHRlci1zbHVnXCJcclxuICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7Y2ZnLmJhc2VVcmx9LyR7Y2ZnLm1hbmdhU3ViU3RyaW5nfS8ke2NoYXB0ZXJJZH0vP3N0eWxlPWxpc3RgO1xyXG4gICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IHBhZ2VzID0gW107XHJcbiAgICAgICAgICAgIGNvbnN0IHBhZ2VFbGVtZW50cyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKHNlbGVjdG9ycy5wYWdlQnJlYWspO1xyXG5cclxuICAgICAgICAgICAgZm9yIChjb25zdCBpbWcgb2YgcGFnZUVsZW1lbnRzKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBzcmMgPSBpbWFnZUZyb21FbGVtZW50KGltZyk7XHJcbiAgICAgICAgICAgICAgICBpZiAoc3JjICYmICFzcmMuaW5jbHVkZXMoJ2xvZ28nKSAmJiAhc3JjLmluY2x1ZGVzKCdpY29uJykgJiYgIXNyYy5pbmNsdWRlcygnYXZhdGFyJykpIHtcclxuICAgICAgICAgICAgICAgICAgICBwYWdlcy5wdXNoKHNyYy50cmltKCkpO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICByZXR1cm4gcGFnZXM7XHJcbiAgICAgICAgfSxcclxuICAgIH07XHJcbn1cclxuXHJcbm1vZHVsZS5leHBvcnRzID0geyBjcmVhdGVNYWRhcmFTb3VyY2UsIERFRkFVTFRfU0VMRUNUT1JTLCBERUZBVUxUX0hFQURFUlMgfTtcclxuIiwgIi8qKlxyXG4gKiBNYW5odWFVUyBFeHRlbnNpb24gZm9yIE1hbmd5b21pXHJcbiAqIFVzZXMgTWFkYXJhIFdvcmRQcmVzcyBUaGVtZVxyXG4gKiBodHRwczovL21hbmh1YXVzLm9yZ1xyXG4gKi9cclxuXHJcbmNvbnN0IHsgY3JlYXRlTWFkYXJhU291cmNlIH0gPSByZXF1aXJlKCcuLi8uLi9saWIvdGhlbWVzL01hZGFyYS9NYWRhcmFCYXNlJyk7XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IGNyZWF0ZU1hZGFyYVNvdXJjZSh7XHJcbiAgICBiYXNlVXJsOiAnaHR0cHM6Ly9tYW5odWF1cy5vcmcnLFxyXG4gICAgbmFtZTogJ01hbmh1YVVTJyxcclxuICAgIGlkOiAnbWFuaHVhdXMnLFxyXG5cclxuICAgIC8vIFJhdGUgbGltaXRpbmdcclxuICAgIHJhdGVMaW1pdDogMzAwLFxyXG5cclxuICAgIC8vIFBhdGggY29uZmlndXJhdGlvblxyXG4gICAgbWFuZ2FTdWJTdHJpbmc6ICdtYW5nYScsXHJcblxyXG4gICAgLy8gVXNlIG5ldyBjaGFwdGVyIGVuZHBvaW50XHJcbiAgICB1c2VOZXdDaGFwdGVyRW5kcG9pbnQ6IHRydWUsXHJcblxyXG4gICAgLy8gVGFjaGl5b21pIHNvdXJjZSBuYW1lcyB0aGlzIGV4dGVuc2lvbiBtYXBzIHRvXHJcbiAgICB0YWNoaXlvbWlOYW1lczogWydNYW5odWFVUyddLFxyXG59KTtcclxuIl0sCiAgIm1hcHBpbmdzIjogIjs7Ozs7O0FBQUE7QUFBQSwyQkFBQUEsVUFBQUMsU0FBQTtBQWVBLGFBQVMsTUFBTSxJQUFJO0FBQ2YsYUFBTyxJQUFJLFFBQVEsYUFBVyxXQUFXLFNBQVMsRUFBRSxDQUFDO0FBQUEsSUFDekQ7QUFRQSxhQUFTLGNBQWMsTUFBTTtBQUN6QixhQUFPLEtBQUssVUFBVSxLQUFLLEVBQ3RCLFFBQVEsb0JBQW9CLEVBQUUsRUFDOUIsUUFBUSxTQUFTLEdBQUc7QUFBQSxJQUM3QjtBQVFBLGFBQVMsYUFBYSxNQUFNO0FBQ3hCLFlBQU0sa0JBQWtCLE9BQU8sY0FBYyxjQUFjLFlBQVk7QUFDdkUsVUFBSSxpQkFBaUI7QUFDakIsZUFBTyxnQkFBZ0IsSUFBSTtBQUFBLE1BQy9CO0FBRUEsWUFBTSxTQUFTLElBQUksVUFBVTtBQUM3QixhQUFPLE9BQU8sZ0JBQWdCLE1BQU0sV0FBVztBQUFBLElBQ25EO0FBUUEsYUFBUyxPQUFPLEtBQUssU0FBUztBQUMxQixVQUFJLENBQUM7QUFBSyxlQUFPO0FBQ2pCLFVBQUksSUFBSSxXQUFXLElBQUk7QUFBRyxlQUFPLFdBQVc7QUFDNUMsVUFBSSxJQUFJLFdBQVcsR0FBRztBQUFHLGVBQU8sVUFBVTtBQUMxQyxhQUFPO0FBQUEsSUFDWDtBQVNBLFFBQU0sa0JBQWtCO0FBQUEsTUFDcEI7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsSUFDSjtBQU9BLGFBQVMsUUFBUSxLQUFLO0FBQ2xCLFlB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QWlCLFVBQVUsU0FBUztBQUU3RCxxQkFBVyxPQUFPLGNBQWM7QUFDNUIsa0JBQU0sTUFBTSxpQkFBaUIsR0FBRztBQUNoQyxnQkFBSSxPQUFPLENBQUMsSUFBSSxTQUFTLE1BQU0sS0FBSyxDQUFDLElBQUksU0FBUyxNQUFNLEtBQUssQ0FBQyxJQUFJLFNBQVMsUUFBUSxHQUFHO0FBQ2xGLG9CQUFNLEtBQUssSUFBSSxLQUFLLENBQUM7QUFBQSxZQUN6QjtBQUFBLFVBQ0o7QUFFQSxpQkFBTztBQUFBLFFBQ1g7QUFBQSxNQUNKO0FBQUEsSUFDSjtBQUVBLElBQUFELFFBQU8sVUFBVSxFQUFFLG9CQUFBQyxxQkFBb0IsbUJBQW1CLGdCQUFnQjtBQUFBO0FBQUE7OztBQzdqQjFFLElBQU0sRUFBRSxtQkFBbUIsSUFBSTtBQUUvQixPQUFPLFVBQVUsbUJBQW1CO0FBQUEsRUFDaEMsU0FBUztBQUFBLEVBQ1QsTUFBTTtBQUFBLEVBQ04sSUFBSTtBQUFBO0FBQUEsRUFHSixXQUFXO0FBQUE7QUFBQSxFQUdYLGdCQUFnQjtBQUFBO0FBQUEsRUFHaEIsdUJBQXVCO0FBQUE7QUFBQSxFQUd2QixnQkFBZ0IsQ0FBQyxVQUFVO0FBQy9CLENBQUM7IiwKICAibmFtZXMiOiBbImV4cG9ydHMiLCAibW9kdWxlIiwgImV4cG9ydHMiLCAibW9kdWxlIiwgImNyZWF0ZU1hZGFyYVNvdXJjZSJdCn0K
