var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};

// lib/core/BaseSource.js
var require_BaseSource = __commonJS({
  "lib/core/BaseSource.js"(exports2, module2) {
    function delay2(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }
    function normalizeSlug(slug) {
      return slug.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[—–]/g, "-");
    }
    function parseHTMLDoc2(html) {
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
    function createRateLimiter2(minInterval = 600) {
      let lastRequestTime = 0;
      return {
        async wait() {
          const now = Date.now();
          const timeSinceLast = now - lastRequestTime;
          if (timeSinceLast < minInterval) {
            await delay2(minInterval - timeSinceLast);
          }
          lastRequestTime = Date.now();
        }
      };
    }
    module2.exports = {
      // Utilities
      delay: delay2,
      normalizeSlug,
      parseHTMLDoc: parseHTMLDoc2,
      fixUrl,
      // Ad filtering
      AD_URL_PATTERNS,
      AD_CONTENT_PATTERNS,
      isAdUrl,
      isAdElement,
      // Rate limiting
      createRateLimiter: createRateLimiter2
    };
  }
});

// sources/weebcentral/source.js
var { delay, parseHTMLDoc, createRateLimiter } = require_BaseSource();
var BASE_URL = "https://weebcentral.com";
var rateLimiter = createRateLimiter(600);
async function fetchPage(url, retries = 2) {
  await rateLimiter.wait();
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Referer": BASE_URL + "/"
      }
    });
    if (response.status === 429) {
      if (retries > 0) {
        await delay(2e3 + Math.random() * 1e3);
        return fetchPage(url, retries - 1);
      }
      throw new Error("HTTP 429");
    }
    if (!response.ok)
      throw new Error(`HTTP ${response.status}`);
    return response.text();
  } catch (error) {
    if (retries > 0 && error.cause?.code === "ECONNRESET") {
      await delay(1e3);
      return fetchPage(url, retries - 1);
    }
    throw error;
  }
}
function parseMangaList(doc) {
  const items = [], seenIds = /* @__PURE__ */ new Set();
  for (const article of doc.querySelectorAll("article.bg-base-300, article")) {
    try {
      const link = article.querySelector('section a[href*="/series/"]') || article.querySelector('a[href*="/series/"]');
      if (!link)
        continue;
      const href = link.href || link.getAttribute("href") || "";
      const match = href.match(/\/series\/([^/]+)/);
      if (!match)
        continue;
      const id = match[1];
      if (seenIds.has(id))
        continue;
      seenIds.add(id);
      let title = article.querySelector("a.link-hover, section:nth-child(2) a")?.textContent?.trim() || `Series ${id}`;
      let coverUrl = article.querySelector("img")?.src || "";
      if (coverUrl.startsWith("//"))
        coverUrl = "https:" + coverUrl;
      if (title.length > 2)
        items.push({ id, title: title.replace(/\s+/g, " ").trim(), coverUrl, url: href.startsWith("http") ? href : BASE_URL + href });
    } catch {
    }
  }
  return items;
}
module.exports = {
  getImageHeaders: () => ({ "Referer": BASE_URL + "/" }),
  getFilters: () => [
    {
      id: "sort",
      label: "Sort By",
      type: "select",
      default: "Popularity",
      options: [{ value: "Popularity", label: "Popularity" }, { value: "Alphabet", label: "Alphabet" }, { value: "Recently+Added", label: "Recently Added" }, { value: "Latest+Updates", label: "Latest Updates" }]
    },
    {
      id: "status",
      label: "Status",
      type: "select",
      default: "",
      options: [{ value: "", label: "All" }, { value: "Ongoing", label: "Ongoing" }, { value: "Complete", label: "Complete" }]
    },
    {
      id: "type",
      label: "Type",
      type: "select",
      default: "",
      options: [{ value: "", label: "All" }, { value: "Manga", label: "Manga" }, { value: "Manhwa", label: "Manhwa" }, { value: "Manhua", label: "Manhua" }]
    }
  ],
  async getPopularManga(page, filters = {}) {
    const offset = (page - 1) * 32;
    let url = `${BASE_URL}/search/data?limit=32&offset=${offset}&sort=${filters.sort || "Popularity"}&order=Descending&official=Any&display_mode=Full+Display`;
    if (filters.status)
      url += `&included_status=${filters.status}`;
    if (filters.type)
      url += `&included_type=${filters.type}`;
    const manga = parseMangaList(parseHTMLDoc(await fetchPage(url)));
    return { manga, hasNextPage: manga.length >= 32 };
  },
  async getLatestManga(page, filters = {}) {
    const offset = (page - 1) * 32;
    let url = `${BASE_URL}/search/data?limit=32&offset=${offset}&sort=${filters.sort || "Latest+Updates"}&order=Descending&official=Any&display_mode=Full+Display`;
    if (filters.status)
      url += `&included_status=${filters.status}`;
    if (filters.type)
      url += `&included_type=${filters.type}`;
    const manga = parseMangaList(parseHTMLDoc(await fetchPage(url)));
    return { manga, hasNextPage: manga.length >= 32 };
  },
  async searchManga(query, page) {
    const offset = (page - 1) * 32;
    const manga = parseMangaList(parseHTMLDoc(await fetchPage(`${BASE_URL}/search/data?limit=32&offset=${offset}&text=${encodeURIComponent(query)}&sort=Best+Match&order=Descending&official=Any&display_mode=Full+Display`)));
    return { manga, hasNextPage: manga.length >= 32 };
  },
  async getMangaDetails(mangaId) {
    const url = `${BASE_URL}/series/${mangaId}`;
    const doc = parseHTMLDoc(await fetchPage(url));
    const title = doc.querySelector("h1")?.textContent?.trim() || doc.querySelector('meta[property="og:title"]')?.content?.split("|")[0]?.trim() || mangaId;
    let coverUrl = doc.querySelector('meta[property="og:image"]')?.content || doc.querySelector("picture img")?.src || "";
    if (coverUrl.startsWith("//"))
      coverUrl = "https:" + coverUrl;
    const author = doc.querySelector('a[href*="author="]')?.textContent?.trim() || "Unknown";
    let description = "";
    for (const el of doc.querySelectorAll("strong, h3")) {
      if (el.textContent?.trim() === "Description" && el.nextElementSibling) {
        description = el.nextElementSibling.textContent?.trim() || "";
        break;
      }
    }
    if (!description)
      description = doc.querySelector('meta[property="og:description"]')?.content || "";
    let status = "unknown";
    const bodyText = doc.body?.textContent?.toLowerCase() || "";
    if (bodyText.includes("status") && bodyText.includes("ongoing"))
      status = "ongoing";
    else if (bodyText.includes("status") && bodyText.includes("completed"))
      status = "completed";
    const genres = Array.from(doc.querySelectorAll('a[href*="tag="]')).map((t) => t.textContent?.trim()).filter(Boolean);
    return { id: mangaId, title, coverUrl, author, artist: author, description, status, genres, url };
  },
  async getChapterList(mangaId) {
    const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/series/${mangaId}/full-chapter-list`));
    const chapters = [], seenIds = /* @__PURE__ */ new Set();
    for (const link of doc.querySelectorAll('a[href*="/chapters/"]')) {
      const href = link.href || link.getAttribute("href") || "";
      const match = href.match(/\/chapters\/([^\/\?]+)/);
      if (!match)
        continue;
      const chapterId = match[1];
      if (seenIds.has(chapterId))
        continue;
      seenIds.add(chapterId);
      let text = "";
      for (const span of link.querySelectorAll("span")) {
        if ((span.className || "").includes("grow")) {
          text = span.querySelector("span")?.textContent?.trim() || "";
          break;
        }
      }
      const chapterMatch = text.match(/chapter\s*([\d.]+)/i);
      const chapterNumber = chapterMatch ? parseFloat(chapterMatch[1]) : chapters.length + 1;
      chapters.push({ id: chapterId, title: text || `Chapter ${chapterNumber}`, chapterNumber, url: href.startsWith("http") ? href : BASE_URL + href });
    }
    return chapters.sort((a, b) => b.chapterNumber - a.chapterNumber);
  },
  async getChapterPages(chapterId) {
    const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/chapters/${chapterId}/images?reading_style=long_strip`));
    const pages = [];
    for (const img of doc.querySelectorAll('img[alt^="Page"], img')) {
      let src = img.src || "";
      const alt = img.alt || "";
      if (!alt.startsWith("Page") && !src.includes("planeptune"))
        continue;
      if (src.startsWith("//"))
        src = "https:" + src;
      if (src.includes("http"))
        pages.push(src);
    }
    return pages;
  },
  normalizeTachiURL: (rawId) => {
    const m = rawId.match(/(?:series\/)?([^\/]+)/);
    return m ? m[1] : rawId;
  },
  getTachiyomiSourceNames: () => ["Weeb Central", "WeebCentral", "weebcentral"]
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZS5qcyIsICIuLi8uLi9zb3VyY2VzL3dlZWJjZW50cmFsL3NvdXJjZS5qcyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiLyoqXHJcbiAqIEBmaWxlb3ZlcnZpZXcgQ29yZSB1dGlsaXRpZXMgc2hhcmVkIGFjcm9zcyBhbGwgZXh0ZW5zaW9ucy5cclxuICogVGhlc2UgYXJlIHRydWx5IGNvbW1vbiBoZWxwZXJzIC0gTk9UIHRoZSBtYWluIGV4dGVuc2lvbiBsb2dpYy5cclxuICogRWFjaCBleHRlbnNpb24gaW1wbGVtZW50cyBpdHMgb3duIG1ldGhvZHMsIGltcG9ydGluZyB1dGlsaXRpZXMgYXMgbmVlZGVkLlxyXG4gKi9cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBVdGlsaXR5IEZ1bmN0aW9ucyAoY2FuIGJlIGltcG9ydGVkIGJ5IGV4dGVuc2lvbnMpXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIERlbGF5IGV4ZWN1dGlvbiBmb3Igc3BlY2lmaWVkIG1pbGxpc2Vjb25kcy5cclxuICogQHBhcmFtIHtudW1iZXJ9IG1zIC0gTWlsbGlzZWNvbmRzIHRvIHdhaXRcclxuICogQHJldHVybnMge1Byb21pc2U8dm9pZD59XHJcbiAqL1xyXG5mdW5jdGlvbiBkZWxheShtcykge1xyXG4gICAgcmV0dXJuIG5ldyBQcm9taXNlKHJlc29sdmUgPT4gc2V0VGltZW91dChyZXNvbHZlLCBtcykpO1xyXG59XHJcblxyXG4vKipcclxuICogTm9ybWFsaXplIGRpYWNyaXRpY3MgaW4gc2x1Z3MgKFx1MDBFNFx1MjE5MmEsIFx1MDBGNlx1MjE5Mm8sIFx1MDBGQ1x1MjE5MnUsIGV0Yy4pXHJcbiAqIEZpeGVzIGJyb2tlbiBzbHVncyB3aGVyZSBzcGVjaWFsIGNoYXJhY3RlcnMgYXJlIHN0cmlwcGVkIGluc3RlYWQgb2Ygbm9ybWFsaXplZC5cclxuICogQHBhcmFtIHtzdHJpbmd9IHNsdWcgLSBSYXcgc2x1Z1xyXG4gKiBAcmV0dXJucyB7c3RyaW5nfSAtIE5vcm1hbGl6ZWQgc2x1Z1xyXG4gKi9cclxuZnVuY3Rpb24gbm9ybWFsaXplU2x1ZyhzbHVnKSB7XHJcbiAgICByZXR1cm4gc2x1Zy5ub3JtYWxpemUoJ05GRCcpXHJcbiAgICAgICAgLnJlcGxhY2UoL1tcXHUwMzAwLVxcdTAzNmZdL2csICcnKSAvLyBSZW1vdmUgZGlhY3JpdGljYWwgbWFya3NcclxuICAgICAgICAucmVwbGFjZSgvW1x1MjAxNFx1MjAxM10vZywgJy0nKTsgLy8gSGFuZGxlIGVtLWRhc2gvZW4tZGFzaFxyXG59XHJcblxyXG4vKipcclxuICogUGFyc2UgSFRNTCBzdHJpbmcgaW50byBhIERPTSBkb2N1bWVudC5cclxuICogVXNlcyBzYW5kYm94LXByb3ZpZGVkIHBhcnNlSFRNTCBvciBmYWxscyBiYWNrIHRvIERPTVBhcnNlci5cclxuICogQHBhcmFtIHtzdHJpbmd9IGh0bWwgLSBIVE1MIHN0cmluZyB0byBwYXJzZVxyXG4gKiBAcmV0dXJucyB7RG9jdW1lbnR9XHJcbiAqL1xyXG5mdW5jdGlvbiBwYXJzZUhUTUxEb2MoaHRtbCkge1xyXG4gICAgY29uc3QgZ2xvYmFsUGFyc2VIVE1MID0gdHlwZW9mIHBhcnNlSFRNTCAhPT0gJ3VuZGVmaW5lZCcgPyBwYXJzZUhUTUwgOiBudWxsO1xyXG4gICAgaWYgKGdsb2JhbFBhcnNlSFRNTCkge1xyXG4gICAgICAgIHJldHVybiBnbG9iYWxQYXJzZUhUTUwoaHRtbCk7XHJcbiAgICB9XHJcbiAgICAvLyBGYWxsYmFjayBmb3Igbm9uLXNhbmRib3hlZCBlbnZpcm9ubWVudHMgKGRldmVsb3BtZW50KVxyXG4gICAgY29uc3QgcGFyc2VyID0gbmV3IERPTVBhcnNlcigpO1xyXG4gICAgcmV0dXJuIHBhcnNlci5wYXJzZUZyb21TdHJpbmcoaHRtbCwgJ3RleHQvaHRtbCcpO1xyXG59XHJcblxyXG4vKipcclxuICogRml4IHByb3RvY29sLXJlbGF0aXZlIG9yIHJlbGF0aXZlIFVSTHMuXHJcbiAqIEBwYXJhbSB7c3RyaW5nfSB1cmwgLSBVUkwgdG8gZml4XHJcbiAqIEBwYXJhbSB7c3RyaW5nfSBiYXNlVXJsIC0gQmFzZSBVUkwgZm9yIHJlbGF0aXZlIHBhdGhzXHJcbiAqIEByZXR1cm5zIHtzdHJpbmd9XHJcbiAqL1xyXG5mdW5jdGlvbiBmaXhVcmwodXJsLCBiYXNlVXJsKSB7XHJcbiAgICBpZiAoIXVybCkgcmV0dXJuICcnO1xyXG4gICAgaWYgKHVybC5zdGFydHNXaXRoKCcvLycpKSByZXR1cm4gJ2h0dHBzOicgKyB1cmw7XHJcbiAgICBpZiAodXJsLnN0YXJ0c1dpdGgoJy8nKSkgcmV0dXJuIGJhc2VVcmwgKyB1cmw7XHJcbiAgICByZXR1cm4gdXJsO1xyXG59XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gQWQgRmlsdGVyaW5nIFBhdHRlcm5zXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxuLyoqXHJcbiAqIENvbW1vbiBhZCBuZXR3b3JrIFVSTCBwYXR0ZXJucyB0byBmaWx0ZXIgb3V0LlxyXG4gKi9cclxuY29uc3QgQURfVVJMX1BBVFRFUk5TID0gW1xyXG4gICAgJ2RvdWJsZWNsaWNrJyxcclxuICAgICdnb29nbGVzeW5kaWNhdGlvbicsXHJcbiAgICAnYWRzZXJ2aWNlJyxcclxuICAgICdhbWF6b24tYWRzeXN0ZW0nLFxyXG4gICAgJ2Fkcy4nLFxyXG4gICAgJ2Jhbm5lcicsXHJcbiAgICAnc291bG1hdGUnLFxyXG4gICAgJ3dlYm5vdmVsJyxcclxuICAgICdkYXRpbmcnLFxyXG4gICAgJ2JldHRpbmcnLFxyXG4gICAgJ2Nhc2lubycsXHJcbl07XHJcblxyXG4vKipcclxuICogQ2hlY2sgaWYgVVJMIGlzIGxpa2VseSBhbiBhZC5cclxuICogQHBhcmFtIHtzdHJpbmd9IHVybCAtIFVSTCB0byBjaGVja1xyXG4gKiBAcmV0dXJucyB7Ym9vbGVhbn1cclxuICovXHJcbmZ1bmN0aW9uIGlzQWRVcmwodXJsKSB7XHJcbiAgICBjb25zdCBsb3dlciA9IHVybC50b0xvd2VyQ2FzZSgpO1xyXG4gICAgcmV0dXJuIEFEX1VSTF9QQVRURVJOUy5zb21lKHBhdHRlcm4gPT4gbG93ZXIuaW5jbHVkZXMocGF0dGVybikpO1xyXG59XHJcblxyXG4vKipcclxuICogQ29tbW9uIGFkLXJlbGF0ZWQgSFRNTCBjb250ZW50IHBhdHRlcm5zLlxyXG4gKi9cclxuY29uc3QgQURfQ09OVEVOVF9QQVRURVJOUyA9IFtcclxuICAgICdhZHZlcnRpc2VtZW50JyxcclxuICAgICdzcG9uc29yJyxcclxuICAgICdwcm9tb3RlZCcsXHJcbiAgICAnc291bG1hdGUnLFxyXG4gICAgJ2RhdGluZycsXHJcbl07XHJcblxyXG4vKipcclxuICogQ2hlY2sgaWYgZWxlbWVudCBpcyBsaWtlbHkgYW4gYWQgYmFzZWQgb24gY29udGVudC9jbGFzcy5cclxuICogQHBhcmFtIHtFbGVtZW50fSBlbCAtIEVsZW1lbnQgdG8gY2hlY2tcclxuICogQHJldHVybnMge2Jvb2xlYW59XHJcbiAqL1xyXG5mdW5jdGlvbiBpc0FkRWxlbWVudChlbCkge1xyXG4gICAgY29uc3QgaHRtbCA9IGVsLmlubmVySFRNTD8udG9Mb3dlckNhc2UoKSB8fCAnJztcclxuICAgIGNvbnN0IGNsYXNzTmFtZSA9IGVsLmNsYXNzTmFtZT8udG9Mb3dlckNhc2UoKSB8fCAnJztcclxuXHJcbiAgICBpZiAoY2xhc3NOYW1lLmluY2x1ZGVzKCdhZCcpKSByZXR1cm4gdHJ1ZTtcclxuICAgIHJldHVybiBBRF9DT05URU5UX1BBVFRFUk5TLnNvbWUocGF0dGVybiA9PiBodG1sLmluY2x1ZGVzKHBhdHRlcm4pKTtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIFJhdGUgTGltaXRpbmdcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogQ3JlYXRlIGEgcmF0ZSBsaW1pdGVyIGZvciBhIHNvdXJjZS5cclxuICogQHBhcmFtIHtudW1iZXJ9IG1pbkludGVydmFsIC0gTWluaW11bSBtaWxsaXNlY29uZHMgYmV0d2VlbiByZXF1ZXN0c1xyXG4gKiBAcmV0dXJucyB7e3dhaXQ6ICgpID0+IFByb21pc2U8dm9pZD59fVxyXG4gKi9cclxuZnVuY3Rpb24gY3JlYXRlUmF0ZUxpbWl0ZXIobWluSW50ZXJ2YWwgPSA2MDApIHtcclxuICAgIGxldCBsYXN0UmVxdWVzdFRpbWUgPSAwO1xyXG5cclxuICAgIHJldHVybiB7XHJcbiAgICAgICAgYXN5bmMgd2FpdCgpIHtcclxuICAgICAgICAgICAgY29uc3Qgbm93ID0gRGF0ZS5ub3coKTtcclxuICAgICAgICAgICAgY29uc3QgdGltZVNpbmNlTGFzdCA9IG5vdyAtIGxhc3RSZXF1ZXN0VGltZTtcclxuICAgICAgICAgICAgaWYgKHRpbWVTaW5jZUxhc3QgPCBtaW5JbnRlcnZhbCkge1xyXG4gICAgICAgICAgICAgICAgYXdhaXQgZGVsYXkobWluSW50ZXJ2YWwgLSB0aW1lU2luY2VMYXN0KTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICBsYXN0UmVxdWVzdFRpbWUgPSBEYXRlLm5vdygpO1xyXG4gICAgICAgIH1cclxuICAgIH07XHJcbn1cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBFeHBvcnRzXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG5cclxubW9kdWxlLmV4cG9ydHMgPSB7XHJcbiAgICAvLyBVdGlsaXRpZXNcclxuICAgIGRlbGF5LFxyXG4gICAgbm9ybWFsaXplU2x1ZyxcclxuICAgIHBhcnNlSFRNTERvYyxcclxuICAgIGZpeFVybCxcclxuXHJcbiAgICAvLyBBZCBmaWx0ZXJpbmdcclxuICAgIEFEX1VSTF9QQVRURVJOUyxcclxuICAgIEFEX0NPTlRFTlRfUEFUVEVSTlMsXHJcbiAgICBpc0FkVXJsLFxyXG4gICAgaXNBZEVsZW1lbnQsXHJcblxyXG4gICAgLy8gUmF0ZSBsaW1pdGluZ1xyXG4gICAgY3JlYXRlUmF0ZUxpbWl0ZXIsXHJcbn07XHJcbiIsICIvKipcclxuICogV2VlYkNlbnRyYWwgc291cmNlIC0gdW5pcXVlIGV4dGVuc2lvblxyXG4gKi9cclxuXHJcbmNvbnN0IHsgZGVsYXksIHBhcnNlSFRNTERvYywgY3JlYXRlUmF0ZUxpbWl0ZXIgfSA9IHJlcXVpcmUoJy4uLy4uL2xpYi9jb3JlL0Jhc2VTb3VyY2UnKTtcclxuXHJcbmNvbnN0IEJBU0VfVVJMID0gJ2h0dHBzOi8vd2VlYmNlbnRyYWwuY29tJztcclxuY29uc3QgcmF0ZUxpbWl0ZXIgPSBjcmVhdGVSYXRlTGltaXRlcig2MDApO1xyXG5cclxuYXN5bmMgZnVuY3Rpb24gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyA9IDIpIHtcclxuICAgIGF3YWl0IHJhdGVMaW1pdGVyLndhaXQoKTtcclxuICAgIHRyeSB7XHJcbiAgICAgICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBmZXRjaCh1cmwsIHtcclxuICAgICAgICAgICAgaGVhZGVyczoge1xyXG4gICAgICAgICAgICAgICAgJ1VzZXItQWdlbnQnOiAnTW96aWxsYS81LjAgKFdpbmRvd3MgTlQgMTAuMDsgV2luNjQ7IHg2NCkgQXBwbGVXZWJLaXQvNTM3LjM2JyxcclxuICAgICAgICAgICAgICAgICdBY2NlcHQnOiAndGV4dC9odG1sLGFwcGxpY2F0aW9uL3hodG1sK3htbCxhcHBsaWNhdGlvbi94bWw7cT0wLjksaW1hZ2Uvd2VicCwqLyo7cT0wLjgnLFxyXG4gICAgICAgICAgICAgICAgJ1JlZmVyZXInOiBCQVNFX1VSTCArICcvJyxcclxuICAgICAgICAgICAgfSxcclxuICAgICAgICB9KTtcclxuICAgICAgICBpZiAocmVzcG9uc2Uuc3RhdHVzID09PSA0MjkpIHtcclxuICAgICAgICAgICAgaWYgKHJldHJpZXMgPiAwKSB7IGF3YWl0IGRlbGF5KDIwMDAgKyBNYXRoLnJhbmRvbSgpICogMTAwMCk7IHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7IH1cclxuICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdIVFRQIDQyOScpO1xyXG4gICAgICAgIH1cclxuICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB0aHJvdyBuZXcgRXJyb3IoYEhUVFAgJHtyZXNwb25zZS5zdGF0dXN9YCk7XHJcbiAgICAgICAgcmV0dXJuIHJlc3BvbnNlLnRleHQoKTtcclxuICAgIH0gY2F0Y2ggKGVycm9yKSB7XHJcbiAgICAgICAgaWYgKHJldHJpZXMgPiAwICYmIGVycm9yLmNhdXNlPy5jb2RlID09PSAnRUNPTk5SRVNFVCcpIHsgYXdhaXQgZGVsYXkoMTAwMCk7IHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7IH1cclxuICAgICAgICB0aHJvdyBlcnJvcjtcclxuICAgIH1cclxufVxyXG5cclxuZnVuY3Rpb24gcGFyc2VNYW5nYUxpc3QoZG9jKSB7XHJcbiAgICBjb25zdCBpdGVtcyA9IFtdLCBzZWVuSWRzID0gbmV3IFNldCgpO1xyXG4gICAgZm9yIChjb25zdCBhcnRpY2xlIG9mIGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdhcnRpY2xlLmJnLWJhc2UtMzAwLCBhcnRpY2xlJykpIHtcclxuICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICBjb25zdCBsaW5rID0gYXJ0aWNsZS5xdWVyeVNlbGVjdG9yKCdzZWN0aW9uIGFbaHJlZio9XCIvc2VyaWVzL1wiXScpIHx8IGFydGljbGUucXVlcnlTZWxlY3RvcignYVtocmVmKj1cIi9zZXJpZXMvXCJdJyk7XHJcbiAgICAgICAgICAgIGlmICghbGluaykgY29udGludWU7XHJcbiAgICAgICAgICAgIGNvbnN0IGhyZWYgPSBsaW5rLmhyZWYgfHwgbGluay5nZXRBdHRyaWJ1dGUoJ2hyZWYnKSB8fCAnJztcclxuICAgICAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9cXC9zZXJpZXNcXC8oW14vXSspLyk7XHJcbiAgICAgICAgICAgIGlmICghbWF0Y2gpIGNvbnRpbnVlO1xyXG4gICAgICAgICAgICBjb25zdCBpZCA9IG1hdGNoWzFdO1xyXG4gICAgICAgICAgICBpZiAoc2Vlbklkcy5oYXMoaWQpKSBjb250aW51ZTtcclxuICAgICAgICAgICAgc2Vlbklkcy5hZGQoaWQpO1xyXG5cclxuICAgICAgICAgICAgbGV0IHRpdGxlID0gYXJ0aWNsZS5xdWVyeVNlbGVjdG9yKCdhLmxpbmstaG92ZXIsIHNlY3Rpb246bnRoLWNoaWxkKDIpIGEnKT8udGV4dENvbnRlbnQ/LnRyaW0oKSB8fCBgU2VyaWVzICR7aWR9YDtcclxuICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gYXJ0aWNsZS5xdWVyeVNlbGVjdG9yKCdpbWcnKT8uc3JjIHx8ICcnO1xyXG4gICAgICAgICAgICBpZiAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLy8nKSkgY292ZXJVcmwgPSAnaHR0cHM6JyArIGNvdmVyVXJsO1xyXG5cclxuICAgICAgICAgICAgaWYgKHRpdGxlLmxlbmd0aCA+IDIpIGl0ZW1zLnB1c2goeyBpZCwgdGl0bGU6IHRpdGxlLnJlcGxhY2UoL1xccysvZywgJyAnKS50cmltKCksIGNvdmVyVXJsLCB1cmw6IGhyZWYuc3RhcnRzV2l0aCgnaHR0cCcpID8gaHJlZiA6IEJBU0VfVVJMICsgaHJlZiB9KTtcclxuICAgICAgICB9IGNhdGNoIHsgfVxyXG4gICAgfVxyXG4gICAgcmV0dXJuIGl0ZW1zO1xyXG59XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuICAgIGdldEltYWdlSGVhZGVyczogKCkgPT4gKHsgJ1JlZmVyZXInOiBCQVNFX1VSTCArICcvJyB9KSxcclxuXHJcbiAgICBnZXRGaWx0ZXJzOiAoKSA9PiBbXHJcbiAgICAgICAge1xyXG4gICAgICAgICAgICBpZDogJ3NvcnQnLCBsYWJlbDogJ1NvcnQgQnknLCB0eXBlOiAnc2VsZWN0JywgZGVmYXVsdDogJ1BvcHVsYXJpdHknLFxyXG4gICAgICAgICAgICBvcHRpb25zOiBbeyB2YWx1ZTogJ1BvcHVsYXJpdHknLCBsYWJlbDogJ1BvcHVsYXJpdHknIH0sIHsgdmFsdWU6ICdBbHBoYWJldCcsIGxhYmVsOiAnQWxwaGFiZXQnIH0sIHsgdmFsdWU6ICdSZWNlbnRseStBZGRlZCcsIGxhYmVsOiAnUmVjZW50bHkgQWRkZWQnIH0sIHsgdmFsdWU6ICdMYXRlc3QrVXBkYXRlcycsIGxhYmVsOiAnTGF0ZXN0IFVwZGF0ZXMnIH1dXHJcbiAgICAgICAgfSxcclxuICAgICAgICB7XHJcbiAgICAgICAgICAgIGlkOiAnc3RhdHVzJywgbGFiZWw6ICdTdGF0dXMnLCB0eXBlOiAnc2VsZWN0JywgZGVmYXVsdDogJycsXHJcbiAgICAgICAgICAgIG9wdGlvbnM6IFt7IHZhbHVlOiAnJywgbGFiZWw6ICdBbGwnIH0sIHsgdmFsdWU6ICdPbmdvaW5nJywgbGFiZWw6ICdPbmdvaW5nJyB9LCB7IHZhbHVlOiAnQ29tcGxldGUnLCBsYWJlbDogJ0NvbXBsZXRlJyB9XVxyXG4gICAgICAgIH0sXHJcbiAgICAgICAge1xyXG4gICAgICAgICAgICBpZDogJ3R5cGUnLCBsYWJlbDogJ1R5cGUnLCB0eXBlOiAnc2VsZWN0JywgZGVmYXVsdDogJycsXHJcbiAgICAgICAgICAgIG9wdGlvbnM6IFt7IHZhbHVlOiAnJywgbGFiZWw6ICdBbGwnIH0sIHsgdmFsdWU6ICdNYW5nYScsIGxhYmVsOiAnTWFuZ2EnIH0sIHsgdmFsdWU6ICdNYW5od2EnLCBsYWJlbDogJ01hbmh3YScgfSwgeyB2YWx1ZTogJ01hbmh1YScsIGxhYmVsOiAnTWFuaHVhJyB9XVxyXG4gICAgICAgIH0sXHJcbiAgICBdLFxyXG5cclxuICAgIGFzeW5jIGdldFBvcHVsYXJNYW5nYShwYWdlLCBmaWx0ZXJzID0ge30pIHtcclxuICAgICAgICBjb25zdCBvZmZzZXQgPSAocGFnZSAtIDEpICogMzI7XHJcbiAgICAgICAgbGV0IHVybCA9IGAke0JBU0VfVVJMfS9zZWFyY2gvZGF0YT9saW1pdD0zMiZvZmZzZXQ9JHtvZmZzZXR9JnNvcnQ9JHtmaWx0ZXJzLnNvcnQgfHwgJ1BvcHVsYXJpdHknfSZvcmRlcj1EZXNjZW5kaW5nJm9mZmljaWFsPUFueSZkaXNwbGF5X21vZGU9RnVsbCtEaXNwbGF5YDtcclxuICAgICAgICBpZiAoZmlsdGVycy5zdGF0dXMpIHVybCArPSBgJmluY2x1ZGVkX3N0YXR1cz0ke2ZpbHRlcnMuc3RhdHVzfWA7XHJcbiAgICAgICAgaWYgKGZpbHRlcnMudHlwZSkgdXJsICs9IGAmaW5jbHVkZWRfdHlwZT0ke2ZpbHRlcnMudHlwZX1gO1xyXG4gICAgICAgIGNvbnN0IG1hbmdhID0gcGFyc2VNYW5nYUxpc3QocGFyc2VIVE1MRG9jKGF3YWl0IGZldGNoUGFnZSh1cmwpKSk7XHJcbiAgICAgICAgcmV0dXJuIHsgbWFuZ2EsIGhhc05leHRQYWdlOiBtYW5nYS5sZW5ndGggPj0gMzIgfTtcclxuICAgIH0sXHJcblxyXG4gICAgYXN5bmMgZ2V0TGF0ZXN0TWFuZ2EocGFnZSwgZmlsdGVycyA9IHt9KSB7XHJcbiAgICAgICAgY29uc3Qgb2Zmc2V0ID0gKHBhZ2UgLSAxKSAqIDMyO1xyXG4gICAgICAgIGxldCB1cmwgPSBgJHtCQVNFX1VSTH0vc2VhcmNoL2RhdGE/bGltaXQ9MzImb2Zmc2V0PSR7b2Zmc2V0fSZzb3J0PSR7ZmlsdGVycy5zb3J0IHx8ICdMYXRlc3QrVXBkYXRlcyd9Jm9yZGVyPURlc2NlbmRpbmcmb2ZmaWNpYWw9QW55JmRpc3BsYXlfbW9kZT1GdWxsK0Rpc3BsYXlgO1xyXG4gICAgICAgIGlmIChmaWx0ZXJzLnN0YXR1cykgdXJsICs9IGAmaW5jbHVkZWRfc3RhdHVzPSR7ZmlsdGVycy5zdGF0dXN9YDtcclxuICAgICAgICBpZiAoZmlsdGVycy50eXBlKSB1cmwgKz0gYCZpbmNsdWRlZF90eXBlPSR7ZmlsdGVycy50eXBlfWA7XHJcbiAgICAgICAgY29uc3QgbWFuZ2EgPSBwYXJzZU1hbmdhTGlzdChwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKHVybCkpKTtcclxuICAgICAgICByZXR1cm4geyBtYW5nYSwgaGFzTmV4dFBhZ2U6IG1hbmdhLmxlbmd0aCA+PSAzMiB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBzZWFyY2hNYW5nYShxdWVyeSwgcGFnZSkge1xyXG4gICAgICAgIGNvbnN0IG9mZnNldCA9IChwYWdlIC0gMSkgKiAzMjtcclxuICAgICAgICBjb25zdCBtYW5nYSA9IHBhcnNlTWFuZ2FMaXN0KHBhcnNlSFRNTERvYyhhd2FpdCBmZXRjaFBhZ2UoYCR7QkFTRV9VUkx9L3NlYXJjaC9kYXRhP2xpbWl0PTMyJm9mZnNldD0ke29mZnNldH0mdGV4dD0ke2VuY29kZVVSSUNvbXBvbmVudChxdWVyeSl9JnNvcnQ9QmVzdCtNYXRjaCZvcmRlcj1EZXNjZW5kaW5nJm9mZmljaWFsPUFueSZkaXNwbGF5X21vZGU9RnVsbCtEaXNwbGF5YCkpKTtcclxuICAgICAgICByZXR1cm4geyBtYW5nYSwgaGFzTmV4dFBhZ2U6IG1hbmdhLmxlbmd0aCA+PSAzMiB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBnZXRNYW5nYURldGFpbHMobWFuZ2FJZCkge1xyXG4gICAgICAgIGNvbnN0IHVybCA9IGAke0JBU0VfVVJMfS9zZXJpZXMvJHttYW5nYUlkfWA7XHJcbiAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGF3YWl0IGZldGNoUGFnZSh1cmwpKTtcclxuXHJcbiAgICAgICAgY29uc3QgdGl0bGUgPSBkb2MucXVlcnlTZWxlY3RvcignaDEnKT8udGV4dENvbnRlbnQ/LnRyaW0oKSB8fCBkb2MucXVlcnlTZWxlY3RvcignbWV0YVtwcm9wZXJ0eT1cIm9nOnRpdGxlXCJdJyk/LmNvbnRlbnQ/LnNwbGl0KCd8JylbMF0/LnRyaW0oKSB8fCBtYW5nYUlkO1xyXG4gICAgICAgIGxldCBjb3ZlclVybCA9IGRvYy5xdWVyeVNlbGVjdG9yKCdtZXRhW3Byb3BlcnR5PVwib2c6aW1hZ2VcIl0nKT8uY29udGVudCB8fCBkb2MucXVlcnlTZWxlY3RvcigncGljdHVyZSBpbWcnKT8uc3JjIHx8ICcnO1xyXG4gICAgICAgIGlmIChjb3ZlclVybC5zdGFydHNXaXRoKCcvLycpKSBjb3ZlclVybCA9ICdodHRwczonICsgY292ZXJVcmw7XHJcblxyXG4gICAgICAgIGNvbnN0IGF1dGhvciA9IGRvYy5xdWVyeVNlbGVjdG9yKCdhW2hyZWYqPVwiYXV0aG9yPVwiXScpPy50ZXh0Q29udGVudD8udHJpbSgpIHx8ICdVbmtub3duJztcclxuICAgICAgICBsZXQgZGVzY3JpcHRpb24gPSAnJztcclxuICAgICAgICBmb3IgKGNvbnN0IGVsIG9mIGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdzdHJvbmcsIGgzJykpIHtcclxuICAgICAgICAgICAgaWYgKGVsLnRleHRDb250ZW50Py50cmltKCkgPT09ICdEZXNjcmlwdGlvbicgJiYgZWwubmV4dEVsZW1lbnRTaWJsaW5nKSB7IGRlc2NyaXB0aW9uID0gZWwubmV4dEVsZW1lbnRTaWJsaW5nLnRleHRDb250ZW50Py50cmltKCkgfHwgJyc7IGJyZWFrOyB9XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmICghZGVzY3JpcHRpb24pIGRlc2NyaXB0aW9uID0gZG9jLnF1ZXJ5U2VsZWN0b3IoJ21ldGFbcHJvcGVydHk9XCJvZzpkZXNjcmlwdGlvblwiXScpPy5jb250ZW50IHx8ICcnO1xyXG5cclxuICAgICAgICBsZXQgc3RhdHVzID0gJ3Vua25vd24nO1xyXG4gICAgICAgIGNvbnN0IGJvZHlUZXh0ID0gZG9jLmJvZHk/LnRleHRDb250ZW50Py50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG4gICAgICAgIGlmIChib2R5VGV4dC5pbmNsdWRlcygnc3RhdHVzJykgJiYgYm9keVRleHQuaW5jbHVkZXMoJ29uZ29pbmcnKSkgc3RhdHVzID0gJ29uZ29pbmcnO1xyXG4gICAgICAgIGVsc2UgaWYgKGJvZHlUZXh0LmluY2x1ZGVzKCdzdGF0dXMnKSAmJiBib2R5VGV4dC5pbmNsdWRlcygnY29tcGxldGVkJykpIHN0YXR1cyA9ICdjb21wbGV0ZWQnO1xyXG5cclxuICAgICAgICBjb25zdCBnZW5yZXMgPSBBcnJheS5mcm9tKGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdhW2hyZWYqPVwidGFnPVwiXScpKS5tYXAodCA9PiB0LnRleHRDb250ZW50Py50cmltKCkpLmZpbHRlcihCb29sZWFuKTtcclxuXHJcbiAgICAgICAgcmV0dXJuIHsgaWQ6IG1hbmdhSWQsIHRpdGxlLCBjb3ZlclVybCwgYXV0aG9yLCBhcnRpc3Q6IGF1dGhvciwgZGVzY3JpcHRpb24sIHN0YXR1cywgZ2VucmVzLCB1cmwgfTtcclxuICAgIH0sXHJcblxyXG4gICAgYXN5bmMgZ2V0Q2hhcHRlckxpc3QobWFuZ2FJZCkge1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhhd2FpdCBmZXRjaFBhZ2UoYCR7QkFTRV9VUkx9L3Nlcmllcy8ke21hbmdhSWR9L2Z1bGwtY2hhcHRlci1saXN0YCkpO1xyXG4gICAgICAgIGNvbnN0IGNoYXB0ZXJzID0gW10sIHNlZW5JZHMgPSBuZXcgU2V0KCk7XHJcblxyXG4gICAgICAgIGZvciAoY29uc3QgbGluayBvZiBkb2MucXVlcnlTZWxlY3RvckFsbCgnYVtocmVmKj1cIi9jaGFwdGVycy9cIl0nKSkge1xyXG4gICAgICAgICAgICBjb25zdCBocmVmID0gbGluay5ocmVmIHx8IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcbiAgICAgICAgICAgIGNvbnN0IG1hdGNoID0gaHJlZi5tYXRjaCgvXFwvY2hhcHRlcnNcXC8oW15cXC9cXD9dKykvKTtcclxuICAgICAgICAgICAgaWYgKCFtYXRjaCkgY29udGludWU7XHJcbiAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJJZCA9IG1hdGNoWzFdO1xyXG4gICAgICAgICAgICBpZiAoc2Vlbklkcy5oYXMoY2hhcHRlcklkKSkgY29udGludWU7XHJcbiAgICAgICAgICAgIHNlZW5JZHMuYWRkKGNoYXB0ZXJJZCk7XHJcblxyXG4gICAgICAgICAgICBsZXQgdGV4dCA9ICcnO1xyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IHNwYW4gb2YgbGluay5xdWVyeVNlbGVjdG9yQWxsKCdzcGFuJykpIHtcclxuICAgICAgICAgICAgICAgIGlmICgoc3Bhbi5jbGFzc05hbWUgfHwgJycpLmluY2x1ZGVzKCdncm93JykpIHsgdGV4dCA9IHNwYW4ucXVlcnlTZWxlY3Rvcignc3BhbicpPy50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnOyBicmVhazsgfVxyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJNYXRjaCA9IHRleHQubWF0Y2goL2NoYXB0ZXJcXHMqKFtcXGQuXSspL2kpO1xyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyTnVtYmVyID0gY2hhcHRlck1hdGNoID8gcGFyc2VGbG9hdChjaGFwdGVyTWF0Y2hbMV0pIDogY2hhcHRlcnMubGVuZ3RoICsgMTtcclxuICAgICAgICAgICAgY2hhcHRlcnMucHVzaCh7IGlkOiBjaGFwdGVySWQsIHRpdGxlOiB0ZXh0IHx8IGBDaGFwdGVyICR7Y2hhcHRlck51bWJlcn1gLCBjaGFwdGVyTnVtYmVyLCB1cmw6IGhyZWYuc3RhcnRzV2l0aCgnaHR0cCcpID8gaHJlZiA6IEJBU0VfVVJMICsgaHJlZiB9KTtcclxuICAgICAgICB9XHJcbiAgICAgICAgcmV0dXJuIGNoYXB0ZXJzLnNvcnQoKGEsIGIpID0+IGIuY2hhcHRlck51bWJlciAtIGEuY2hhcHRlck51bWJlcik7XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldENoYXB0ZXJQYWdlcyhjaGFwdGVySWQpIHtcclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKGAke0JBU0VfVVJMfS9jaGFwdGVycy8ke2NoYXB0ZXJJZH0vaW1hZ2VzP3JlYWRpbmdfc3R5bGU9bG9uZ19zdHJpcGApKTtcclxuICAgICAgICBjb25zdCBwYWdlcyA9IFtdO1xyXG4gICAgICAgIGZvciAoY29uc3QgaW1nIG9mIGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdpbWdbYWx0Xj1cIlBhZ2VcIl0sIGltZycpKSB7XHJcbiAgICAgICAgICAgIGxldCBzcmMgPSBpbWcuc3JjIHx8ICcnO1xyXG4gICAgICAgICAgICBjb25zdCBhbHQgPSBpbWcuYWx0IHx8ICcnO1xyXG4gICAgICAgICAgICBpZiAoIWFsdC5zdGFydHNXaXRoKCdQYWdlJykgJiYgIXNyYy5pbmNsdWRlcygncGxhbmVwdHVuZScpKSBjb250aW51ZTtcclxuICAgICAgICAgICAgaWYgKHNyYy5zdGFydHNXaXRoKCcvLycpKSBzcmMgPSAnaHR0cHM6JyArIHNyYztcclxuICAgICAgICAgICAgaWYgKHNyYy5pbmNsdWRlcygnaHR0cCcpKSBwYWdlcy5wdXNoKHNyYyk7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHJldHVybiBwYWdlcztcclxuICAgIH0sXHJcblxyXG4gICAgbm9ybWFsaXplVGFjaGlVUkw6IChyYXdJZCkgPT4geyBjb25zdCBtID0gcmF3SWQubWF0Y2goLyg/OnNlcmllc1xcLyk/KFteXFwvXSspLyk7IHJldHVybiBtID8gbVsxXSA6IHJhd0lkOyB9LFxyXG4gICAgZ2V0VGFjaGl5b21pU291cmNlTmFtZXM6ICgpID0+IFsnV2VlYiBDZW50cmFsJywgJ1dlZWJDZW50cmFsJywgJ3dlZWJjZW50cmFsJ10sXHJcbn07XHJcbiJdLAogICJtYXBwaW5ncyI6ICI7Ozs7OztBQUFBO0FBQUEsMkJBQUFBLFVBQUFDLFNBQUE7QUFlQSxhQUFTQyxPQUFNLElBQUk7QUFDZixhQUFPLElBQUksUUFBUSxhQUFXLFdBQVcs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LGlCQUFpQix1QkFBdUIsR0FBRztBQUM5RCxZQUFNLE9BQU8sS0FBSyxRQUFRLEtBQUssYUFBYSxNQUFNLEtBQUs7QUFDdkQsWUFBTSxRQUFRLEtBQUssTUFBTSx3QkFBd0I7QUFDakQsVUFBSSxDQUFDO0FBQU87QUFDWixZQUFNLFlBQVksTUFBTSxDQUFDO0FBQ3pCLFVBQUksUUFBUSxJQUFJLFNBQVM7QUFBRztBQUM1QixjQUFRLElBQUksU0FBUztBQUVyQixVQUFJLE9BQU87QUFDWCxpQkFBVyxRQUFRLEtBQUssaUJBQWlCLE1BQU0sR0FBRztBQUM5QyxhQUFLLEtBQUssYUFBYSxJQUFJLFNBQVMsTUFBTSxHQUFHO0FBQUUsaUJBQU8sS0FBSyxjQUFjLE1BQU0sR0FBRyxhQUFhLEtBQUssS0FBSztBQUFJO0FBQUEsUUFBTztBQUFBLE1BQ3hIO0FBQ0EsWUFBTSxlQUFlLEtBQUssTUFBTSxxQkFBcUI7QUFDckQsWUFBTSxnQkFBZ0IsZUFBZSxXQUFXLGFBQWEsQ0FBQyxDQUFDLElBQUksU0FBUyxTQUFTO0FBQ3JGLGVBQVMsS0FBSyxFQUFFLElBQUksV0FBVyxPQUFPLFFBQVEsV0FBVyxhQUFhLElBQUksZUFBZSxLQUFLLEtBQUssV0FBVyxNQUFNLElBQUksT0FBTyxXQUFXLEtBQUssQ0FBQztBQUFBLElBQ3BKO0FBQ0EsV0FBTyxTQUFTLEtBQUssQ0FBQyxHQUFHLE1BQU0sRUFBRSxnQkFBZ0IsRUFBRSxhQUFhO0FBQUEsRUFDcEU7QUFBQSxFQUVBLE1BQU0sZ0JBQWdCLFdBQVc7QUFDN0IsVUFBTSxNQUFNLGFBQWEsTUFBTSxVQUFVLEdBQUcsUUFBUSxhQUFhLFNBQVMsa0NBQWtDLENBQUM7QUFDN0csVUFBTSxRQUFRLENBQUM7QUFDZixlQUFXLE9BQU8sSUFBSSxpQkFBaUIsdUJBQXVCLEdBQUc7QUFDN0QsVUFBSSxNQUFNLElBQUksT0FBTztBQUNyQixZQUFNLE1BQU0sSUFBSSxPQUFPO0FBQ3ZCLFVBQUksQ0FBQyxJQUFJLFdBQVcsTUFBTSxLQUFLLENBQUMsSUFBSSxTQUFTLFlBQVk7QUFBRztBQUM1RCxVQUFJLElBQUksV0FBVyxJQUFJO0FBQUcsY0FBTSxXQUFXO0FBQzNDLFVBQUksSUFBSSxTQUFTLE1BQU07QUFBRyxjQUFNLEtBQUssR0FBRztBQUFBLElBQzVDO0FBQ0EsV0FBTztBQUFBLEVBQ1g7QUFBQSxFQUVBLG1CQUFtQixDQUFDLFVBQVU7QUFBRSxVQUFNLElBQUksTUFBTSxNQUFNLHVCQUF1QjtBQUFHLFdBQU8sSUFBSSxFQUFFLENBQUMsSUFBSTtBQUFBLEVBQU87QUFBQSxFQUN6Ryx5QkFBeUIsTUFBTSxDQUFDLGdCQUFnQixlQUFlLGFBQWE7QUFDaEY7IiwKICAibmFtZXMiOiBbImV4cG9ydHMiLCAibW9kdWxlIiwgImRlbGF5IiwgInBhcnNlSFRNTERvYyIsICJjcmVhdGVSYXRlTGltaXRlciJdCn0K
