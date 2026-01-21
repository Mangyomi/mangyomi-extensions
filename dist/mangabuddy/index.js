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

// sources/mangabuddy/source.js
var { delay, parseHTMLDoc, createRateLimiter } = require_BaseSource();
var BASE_URL = "https://mangabuddy.com";
var rateLimiter = createRateLimiter(500);
async function fetchPage(url, retries = 2) {
  await rateLimiter.wait();
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36", "Accept": "text/html,application/xhtml+xml,*/*", "Referer": BASE_URL + "/" }
    });
    if (response.status === 429 && retries > 0) {
      await delay(2e3 + Math.random() * 1e3);
      return fetchPage(url, retries - 1);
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
  for (const card of doc.querySelectorAll(".book-item, .thumb-item-flow")) {
    try {
      const link = card.querySelector("a[href]");
      if (!link)
        continue;
      const href = link.getAttribute("href") || "";
      const match = href.match(/^\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i) || href.match(/mangabuddy\.com\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i);
      if (!match)
        continue;
      const id = match[1];
      if (["latest", "popular", "search", "genres", "authors", "users", "home", "top", "status"].includes(id))
        continue;
      if (seenIds.has(id))
        continue;
      const img = card.querySelector("img");
      if (!img)
        continue;
      let coverUrl = img.getAttribute("data-src") || img.getAttribute("data-original") || img.getAttribute("src") || "";
      if (!coverUrl || coverUrl.includes("x.gif") || coverUrl.includes("mgcdn.xyz"))
        continue;
      if (coverUrl.startsWith("//"))
        coverUrl = "https:" + coverUrl;
      else if (!coverUrl.startsWith("http") && coverUrl.startsWith("/"))
        coverUrl = BASE_URL + coverUrl;
      let title = card.querySelector(".title, h3, .book-title")?.textContent?.trim() || img.getAttribute("alt")?.trim() || "";
      if (!title || title.length < 2)
        continue;
      seenIds.add(id);
      items.push({ id, title, coverUrl, url: href.startsWith("http") ? href : BASE_URL + href });
    } catch {
    }
  }
  return items;
}
function hasNextPage(doc, page) {
  for (const link of doc.querySelectorAll('.pagination a, .page-link, a[href*="page="]')) {
    const match = (link.getAttribute("href") || "").match(/page=(\d+)/);
    if (match && parseInt(match[1]) > page)
      return true;
  }
  return !!doc.querySelector('.pagination .next:not(.disabled), a[rel="next"]');
}
function parseChaptersFromHTML(html, mangaSlug) {
  const doc = parseHTMLDoc(html), chapters = [], seenIds = /* @__PURE__ */ new Set();
  let chapterContainer = doc.querySelector("#chapter-list, ul.chapter-list, .list-chapters") || doc;
  let orderIndex = 0;
  for (const link of chapterContainer.querySelectorAll('a[href*="/chapter"]')) {
    const href = link.getAttribute("href") || "";
    if (!href.includes(`/${mangaSlug}/`))
      continue;
    const chapterMatch = href.match(/\/chapter[- ]?([\d.]+[a-z0-9-]*)/i);
    if (!chapterMatch)
      continue;
    const chapterIdent = chapterMatch[1], numMatch = chapterIdent.match(/^([\d.]+)/), chapterNumber = numMatch ? parseFloat(numMatch[1]) : orderIndex;
    const pathMatch = href.match(/\/([^\/]+\/[^\/]+)$/);
    const chapterId = pathMatch ? pathMatch[1] : `${mangaSlug}/chapter-${chapterIdent}`;
    if (seenIds.has(chapterId))
      continue;
    seenIds.add(chapterId);
    chapters.push({ id: chapterId, title: `Chapter ${chapterIdent}`, chapterNumber, url: href.startsWith("http") ? href : BASE_URL + href, _orderIndex: orderIndex });
    orderIndex++;
  }
  chapters.sort((a, b) => a._orderIndex - b._orderIndex);
  for (const ch of chapters)
    delete ch._orderIndex;
  return chapters;
}
module.exports = {
  getImageHeaders: () => ({ "Referer": BASE_URL + "/", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }),
  async getPopularManga(page) {
    const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/search?status=all&sort=views&page=${page}`));
    return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc, page) };
  },
  async getLatestManga(page) {
    const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/latest?page=${page}`));
    return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc, page) };
  },
  async searchManga(query, page) {
    const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/search?q=${encodeURIComponent(query)}&page=${page}`));
    return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc, page) };
  },
  async getMangaDetails(mangaId) {
    let url = mangaId.startsWith("http") ? mangaId : mangaId.startsWith("/") ? BASE_URL + mangaId : `${BASE_URL}/${mangaId}`;
    const doc = parseHTMLDoc(await fetchPage(url));
    let title = doc.querySelector("h1, .name.box h1")?.textContent?.trim() || doc.querySelector('meta[property="og:title"]')?.getAttribute("content")?.replace(/ - MangaBuddy$/i, "") || mangaId;
    let coverUrl = doc.querySelector(".img-cover img, .thumb img")?.getAttribute("data-src") || doc.querySelector(".img-cover img")?.getAttribute("src") || doc.querySelector('meta[property="og:image"]')?.getAttribute("content") || "";
    if (coverUrl.startsWith("//"))
      coverUrl = "https:" + coverUrl;
    else if (coverUrl && !coverUrl.startsWith("http"))
      coverUrl = BASE_URL + coverUrl;
    const description = doc.querySelector(".section-body.summary p, .summary p, .description")?.textContent?.trim() || doc.querySelector('meta[name="description"]')?.getAttribute("content") || "";
    const genres = Array.from(doc.querySelectorAll('a[href*="/genres/"]')).map((l) => l.textContent?.trim().replace(/,$/, "")).filter(Boolean);
    let status = "unknown";
    const statusLink = doc.querySelector('a[href*="/status/"]');
    if (statusLink) {
      const t = statusLink.textContent?.toLowerCase() || "";
      status = t.includes("ongoing") ? "ongoing" : t.includes("completed") ? "completed" : "unknown";
    }
    const author = doc.querySelector('a[href*="/authors/"]')?.textContent?.trim() || "Unknown";
    return { id: mangaId, title, coverUrl, author, artist: author, description, status, genres, url };
  },
  async getChapterList(mangaId) {
    let url = mangaId.startsWith("http") ? mangaId : mangaId.startsWith("/") ? BASE_URL + mangaId : `${BASE_URL}/${mangaId}`;
    const mangaSlug = mangaId.replace(/^\//, "").split("/")[0];
    const html = await fetchPage(url);
    const bookIdMatch = html.match(/var\s+bookId\s*=\s*(\d+)/);
    if (bookIdMatch) {
      try {
        const apiUrl = `${BASE_URL}/api/manga/${bookIdMatch[1]}/chapters`;
        const response = await fetch(apiUrl, { headers: { "Accept": "application/json, text/html, */*", "Referer": url, "X-Requested-With": "XMLHttpRequest" } });
        if (response.ok) {
          const contentType = response.headers.get("content-type") || "";
          if (contentType.includes("application/json")) {
            const data = await response.json();
            if (Array.isArray(data) && data.length > 0) {
              return data.map((ch, i) => {
                const chapterId = ch.slug || ch.id || `${mangaSlug}/chapter-${ch.number}`;
                const chapterIdent = String(ch.number || ch.chapterNumber || i);
                const numMatch = chapterIdent.match(/^([\d.]+)/);
                return { id: `${mangaSlug}/${chapterId}`, title: ch.title || `Chapter ${chapterIdent}`, chapterNumber: numMatch ? parseFloat(numMatch[1]) : i, url: `${BASE_URL}/${mangaSlug}/${chapterId}` };
              });
            }
          } else {
            const htmlFragment = await response.text();
            const chapters = parseChaptersFromHTML(htmlFragment, mangaSlug);
            if (chapters.length > 0)
              return chapters;
          }
        }
      } catch {
      }
    }
    return parseChaptersFromHTML(html, mangaSlug);
  },
  async getChapterPages(chapterId) {
    let url = chapterId.startsWith("http") ? chapterId : chapterId.startsWith("/") ? BASE_URL + chapterId : `${BASE_URL}/${chapterId}`;
    const html = await fetchPage(url);
    const pages = [], seen = /* @__PURE__ */ new Set();
    const chapImagesMatch = html.match(/chapImages\s*=\s*["']([^"']+)["']/);
    if (chapImagesMatch?.[1]) {
      for (const img of chapImagesMatch[1].split(",")) {
        let src = img.trim();
        if (!src)
          continue;
        if (src.startsWith("//"))
          src = "https:" + src;
        if (!src.startsWith("http") || src.includes("x.gif") || src.includes("mgcdn.xyz") || seen.has(src))
          continue;
        seen.add(src);
        pages.push(src);
      }
    }
    if (pages.length > 0)
      return pages;
    const doc = parseHTMLDoc(html);
    for (const img of doc.querySelectorAll('.chapter-image img, div[id^="img-page"] img, .reading-content img')) {
      let src = img.getAttribute("data-src") || img.getAttribute("src") || "";
      if (!src || src.includes("x.gif") || src.includes("mgcdn.xyz") || !src.startsWith("http") || seen.has(src))
        continue;
      seen.add(src);
      pages.push(src);
    }
    return pages;
  },
  normalizeTachiURL: (rawId) => rawId.replace(/^\//, "").split("/")[0],
  getTachiyomiSourceNames: () => ["MangaBuddy", "Mangabuddy", "mangabuddy"]
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZS5qcyIsICIuLi8uLi9zb3VyY2VzL21hbmdhYnVkZHkvc291cmNlLmpzIl0sCiAgInNvdXJjZXNDb250ZW50IjogWyIvKipcclxuICogQGZpbGVvdmVydmlldyBDb3JlIHV0aWxpdGllcyBzaGFyZWQgYWNyb3NzIGFsbCBleHRlbnNpb25zLlxyXG4gKiBUaGVzZSBhcmUgdHJ1bHkgY29tbW9uIGhlbHBlcnMgLSBOT1QgdGhlIG1haW4gZXh0ZW5zaW9uIGxvZ2ljLlxyXG4gKiBFYWNoIGV4dGVuc2lvbiBpbXBsZW1lbnRzIGl0cyBvd24gbWV0aG9kcywgaW1wb3J0aW5nIHV0aWxpdGllcyBhcyBuZWVkZWQuXHJcbiAqL1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIFV0aWxpdHkgRnVuY3Rpb25zIChjYW4gYmUgaW1wb3J0ZWQgYnkgZXh0ZW5zaW9ucylcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogRGVsYXkgZXhlY3V0aW9uIGZvciBzcGVjaWZpZWQgbWlsbGlzZWNvbmRzLlxyXG4gKiBAcGFyYW0ge251bWJlcn0gbXMgLSBNaWxsaXNlY29uZHMgdG8gd2FpdFxyXG4gKiBAcmV0dXJucyB7UHJvbWlzZTx2b2lkPn1cclxuICovXHJcbmZ1bmN0aW9uIGRlbGF5KG1zKSB7XHJcbiAgICByZXR1cm4gbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIG1zKSk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBOb3JtYWxpemUgZGlhY3JpdGljcyBpbiBzbHVncyAoXHUwMEU0XHUyMTkyYSwgXHUwMEY2XHUyMTkybywgXHUwMEZDXHUyMTkydSwgZXRjLilcclxuICogRml4ZXMgYnJva2VuIHNsdWdzIHdoZXJlIHNwZWNpYWwgY2hhcmFjdGVycyBhcmUgc3RyaXBwZWQgaW5zdGVhZCBvZiBub3JtYWxpemVkLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gc2x1ZyAtIFJhdyBzbHVnXHJcbiAqIEByZXR1cm5zIHtzdHJpbmd9IC0gTm9ybWFsaXplZCBzbHVnXHJcbiAqL1xyXG5mdW5jdGlvbiBub3JtYWxpemVTbHVnKHNsdWcpIHtcclxuICAgIHJldHVybiBzbHVnLm5vcm1hbGl6ZSgnTkZEJylcclxuICAgICAgICAucmVwbGFjZSgvW1xcdTAzMDAtXFx1MDM2Zl0vZywgJycpIC8vIFJlbW92ZSBkaWFjcml0aWNhbCBtYXJrc1xyXG4gICAgICAgIC5yZXBsYWNlKC9bXHUyMDE0XHUyMDEzXS9nLCAnLScpOyAvLyBIYW5kbGUgZW0tZGFzaC9lbi1kYXNoXHJcbn1cclxuXHJcbi8qKlxyXG4gKiBQYXJzZSBIVE1MIHN0cmluZyBpbnRvIGEgRE9NIGRvY3VtZW50LlxyXG4gKiBVc2VzIHNhbmRib3gtcHJvdmlkZWQgcGFyc2VIVE1MIG9yIGZhbGxzIGJhY2sgdG8gRE9NUGFyc2VyLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gaHRtbCAtIEhUTUwgc3RyaW5nIHRvIHBhcnNlXHJcbiAqIEByZXR1cm5zIHtEb2N1bWVudH1cclxuICovXHJcbmZ1bmN0aW9uIHBhcnNlSFRNTERvYyhodG1sKSB7XHJcbiAgICBjb25zdCBnbG9iYWxQYXJzZUhUTUwgPSB0eXBlb2YgcGFyc2VIVE1MICE9PSAndW5kZWZpbmVkJyA/IHBhcnNlSFRNTCA6IG51bGw7XHJcbiAgICBpZiAoZ2xvYmFsUGFyc2VIVE1MKSB7XHJcbiAgICAgICAgcmV0dXJuIGdsb2JhbFBhcnNlSFRNTChodG1sKTtcclxuICAgIH1cclxuICAgIC8vIEZhbGxiYWNrIGZvciBub24tc2FuZGJveGVkIGVudmlyb25tZW50cyAoZGV2ZWxvcG1lbnQpXHJcbiAgICBjb25zdCBwYXJzZXIgPSBuZXcgRE9NUGFyc2VyKCk7XHJcbiAgICByZXR1cm4gcGFyc2VyLnBhcnNlRnJvbVN0cmluZyhodG1sLCAndGV4dC9odG1sJyk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBGaXggcHJvdG9jb2wtcmVsYXRpdmUgb3IgcmVsYXRpdmUgVVJMcy5cclxuICogQHBhcmFtIHtzdHJpbmd9IHVybCAtIFVSTCB0byBmaXhcclxuICogQHBhcmFtIHtzdHJpbmd9IGJhc2VVcmwgLSBCYXNlIFVSTCBmb3IgcmVsYXRpdmUgcGF0aHNcclxuICogQHJldHVybnMge3N0cmluZ31cclxuICovXHJcbmZ1bmN0aW9uIGZpeFVybCh1cmwsIGJhc2VVcmwpIHtcclxuICAgIGlmICghdXJsKSByZXR1cm4gJyc7XHJcbiAgICBpZiAodXJsLnN0YXJ0c1dpdGgoJy8vJykpIHJldHVybiAnaHR0cHM6JyArIHVybDtcclxuICAgIGlmICh1cmwuc3RhcnRzV2l0aCgnLycpKSByZXR1cm4gYmFzZVVybCArIHVybDtcclxuICAgIHJldHVybiB1cmw7XHJcbn1cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBBZCBGaWx0ZXJpbmcgUGF0dGVybnNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogQ29tbW9uIGFkIG5ldHdvcmsgVVJMIHBhdHRlcm5zIHRvIGZpbHRlciBvdXQuXHJcbiAqL1xyXG5jb25zdCBBRF9VUkxfUEFUVEVSTlMgPSBbXHJcbiAgICAnZG91YmxlY2xpY2snLFxyXG4gICAgJ2dvb2dsZXN5bmRpY2F0aW9uJyxcclxuICAgICdhZHNlcnZpY2UnLFxyXG4gICAgJ2FtYXpvbi1hZHN5c3RlbScsXHJcbiAgICAnYWRzLicsXHJcbiAgICAnYmFubmVyJyxcclxuICAgICdzb3VsbWF0ZScsXHJcbiAgICAnd2Vibm92ZWwnLFxyXG4gICAgJ2RhdGluZycsXHJcbiAgICAnYmV0dGluZycsXHJcbiAgICAnY2FzaW5vJyxcclxuXTtcclxuXHJcbi8qKlxyXG4gKiBDaGVjayBpZiBVUkwgaXMgbGlrZWx5IGFuIGFkLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gdXJsIC0gVVJMIHRvIGNoZWNrXHJcbiAqIEByZXR1cm5zIHtib29sZWFufVxyXG4gKi9cclxuZnVuY3Rpb24gaXNBZFVybCh1cmwpIHtcclxuICAgIGNvbnN0IGxvd2VyID0gdXJsLnRvTG93ZXJDYXNlKCk7XHJcbiAgICByZXR1cm4gQURfVVJMX1BBVFRFUk5TLnNvbWUocGF0dGVybiA9PiBsb3dlci5pbmNsdWRlcyhwYXR0ZXJuKSk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBDb21tb24gYWQtcmVsYXRlZCBIVE1MIGNvbnRlbnQgcGF0dGVybnMuXHJcbiAqL1xyXG5jb25zdCBBRF9DT05URU5UX1BBVFRFUk5TID0gW1xyXG4gICAgJ2FkdmVydGlzZW1lbnQnLFxyXG4gICAgJ3Nwb25zb3InLFxyXG4gICAgJ3Byb21vdGVkJyxcclxuICAgICdzb3VsbWF0ZScsXHJcbiAgICAnZGF0aW5nJyxcclxuXTtcclxuXHJcbi8qKlxyXG4gKiBDaGVjayBpZiBlbGVtZW50IGlzIGxpa2VseSBhbiBhZCBiYXNlZCBvbiBjb250ZW50L2NsYXNzLlxyXG4gKiBAcGFyYW0ge0VsZW1lbnR9IGVsIC0gRWxlbWVudCB0byBjaGVja1xyXG4gKiBAcmV0dXJucyB7Ym9vbGVhbn1cclxuICovXHJcbmZ1bmN0aW9uIGlzQWRFbGVtZW50KGVsKSB7XHJcbiAgICBjb25zdCBodG1sID0gZWwuaW5uZXJIVE1MPy50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG4gICAgY29uc3QgY2xhc3NOYW1lID0gZWwuY2xhc3NOYW1lPy50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG5cclxuICAgIGlmIChjbGFzc05hbWUuaW5jbHVkZXMoJ2FkJykpIHJldHVybiB0cnVlO1xyXG4gICAgcmV0dXJuIEFEX0NPTlRFTlRfUEFUVEVSTlMuc29tZShwYXR0ZXJuID0+IGh0bWwuaW5jbHVkZXMocGF0dGVybikpO1xyXG59XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gUmF0ZSBMaW1pdGluZ1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBDcmVhdGUgYSByYXRlIGxpbWl0ZXIgZm9yIGEgc291cmNlLlxyXG4gKiBAcGFyYW0ge251bWJlcn0gbWluSW50ZXJ2YWwgLSBNaW5pbXVtIG1pbGxpc2Vjb25kcyBiZXR3ZWVuIHJlcXVlc3RzXHJcbiAqIEByZXR1cm5zIHt7d2FpdDogKCkgPT4gUHJvbWlzZTx2b2lkPn19XHJcbiAqL1xyXG5mdW5jdGlvbiBjcmVhdGVSYXRlTGltaXRlcihtaW5JbnRlcnZhbCA9IDYwMCkge1xyXG4gICAgbGV0IGxhc3RSZXF1ZXN0VGltZSA9IDA7XHJcblxyXG4gICAgcmV0dXJuIHtcclxuICAgICAgICBhc3luYyB3YWl0KCkge1xyXG4gICAgICAgICAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xyXG4gICAgICAgICAgICBjb25zdCB0aW1lU2luY2VMYXN0ID0gbm93IC0gbGFzdFJlcXVlc3RUaW1lO1xyXG4gICAgICAgICAgICBpZiAodGltZVNpbmNlTGFzdCA8IG1pbkludGVydmFsKSB7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheShtaW5JbnRlcnZhbCAtIHRpbWVTaW5jZUxhc3QpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGxhc3RSZXF1ZXN0VGltZSA9IERhdGUubm93KCk7XHJcbiAgICAgICAgfVxyXG4gICAgfTtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIEV4cG9ydHNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuICAgIC8vIFV0aWxpdGllc1xyXG4gICAgZGVsYXksXHJcbiAgICBub3JtYWxpemVTbHVnLFxyXG4gICAgcGFyc2VIVE1MRG9jLFxyXG4gICAgZml4VXJsLFxyXG5cclxuICAgIC8vIEFkIGZpbHRlcmluZ1xyXG4gICAgQURfVVJMX1BBVFRFUk5TLFxyXG4gICAgQURfQ09OVEVOVF9QQVRURVJOUyxcclxuICAgIGlzQWRVcmwsXHJcbiAgICBpc0FkRWxlbWVudCxcclxuXHJcbiAgICAvLyBSYXRlIGxpbWl0aW5nXHJcbiAgICBjcmVhdGVSYXRlTGltaXRlcixcclxufTtcclxuIiwgIi8qKlxyXG4gKiBNYW5nYUJ1ZGR5IHNvdXJjZSAtIHVuaXF1ZSBleHRlbnNpb25cclxuICogVXNlcyBBUEkgYW5kIERPTSBwYXJzaW5nIHdpdGggZmFsbGJhY2tzXHJcbiAqL1xyXG5cclxuY29uc3QgeyBkZWxheSwgcGFyc2VIVE1MRG9jLCBjcmVhdGVSYXRlTGltaXRlciB9ID0gcmVxdWlyZSgnLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZScpO1xyXG5cclxuY29uc3QgQkFTRV9VUkwgPSAnaHR0cHM6Ly9tYW5nYWJ1ZGR5LmNvbSc7XHJcbmNvbnN0IHJhdGVMaW1pdGVyID0gY3JlYXRlUmF0ZUxpbWl0ZXIoNTAwKTtcclxuXHJcbmFzeW5jIGZ1bmN0aW9uIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgPSAyKSB7XHJcbiAgICBhd2FpdCByYXRlTGltaXRlci53YWl0KCk7XHJcbiAgICB0cnkge1xyXG4gICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgZmV0Y2godXJsLCB7XHJcbiAgICAgICAgICAgIGhlYWRlcnM6IHsgJ1VzZXItQWdlbnQnOiAnTW96aWxsYS81LjAgKFdpbmRvd3MgTlQgMTAuMDsgV2luNjQ7IHg2NCkgQXBwbGVXZWJLaXQvNTM3LjM2JywgJ0FjY2VwdCc6ICd0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLCovKicsICdSZWZlcmVyJzogQkFTRV9VUkwgKyAnLycgfSxcclxuICAgICAgICB9KTtcclxuICAgICAgICBpZiAocmVzcG9uc2Uuc3RhdHVzID09PSA0MjkgJiYgcmV0cmllcyA+IDApIHsgYXdhaXQgZGVsYXkoMjAwMCArIE1hdGgucmFuZG9tKCkgKiAxMDAwKTsgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgLSAxKTsgfVxyXG4gICAgICAgIGlmICghcmVzcG9uc2Uub2spIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c31gKTtcclxuICAgICAgICByZXR1cm4gcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgICAgICBpZiAocmV0cmllcyA+IDAgJiYgZXJyb3IuY2F1c2U/LmNvZGUgPT09ICdFQ09OTlJFU0VUJykgeyBhd2FpdCBkZWxheSgxMDAwKTsgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgLSAxKTsgfVxyXG4gICAgICAgIHRocm93IGVycm9yO1xyXG4gICAgfVxyXG59XHJcblxyXG5mdW5jdGlvbiBwYXJzZU1hbmdhTGlzdChkb2MpIHtcclxuICAgIGNvbnN0IGl0ZW1zID0gW10sIHNlZW5JZHMgPSBuZXcgU2V0KCk7XHJcbiAgICBmb3IgKGNvbnN0IGNhcmQgb2YgZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJy5ib29rLWl0ZW0sIC50aHVtYi1pdGVtLWZsb3cnKSkge1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGxpbmsgPSBjYXJkLnF1ZXJ5U2VsZWN0b3IoJ2FbaHJlZl0nKTtcclxuICAgICAgICAgICAgaWYgKCFsaW5rKSBjb250aW51ZTtcclxuICAgICAgICAgICAgY29uc3QgaHJlZiA9IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcbiAgICAgICAgICAgIGNvbnN0IG1hdGNoID0gaHJlZi5tYXRjaCgvXlxcLyhbYS16MC05XVthLXowLTktXSpbYS16MC05XSkkL2kpIHx8IGhyZWYubWF0Y2goL21hbmdhYnVkZHlcXC5jb21cXC8oW2EtejAtOV1bYS16MC05LV0qW2EtejAtOV0pJC9pKTtcclxuICAgICAgICAgICAgaWYgKCFtYXRjaCkgY29udGludWU7XHJcbiAgICAgICAgICAgIGNvbnN0IGlkID0gbWF0Y2hbMV07XHJcbiAgICAgICAgICAgIGlmIChbJ2xhdGVzdCcsICdwb3B1bGFyJywgJ3NlYXJjaCcsICdnZW5yZXMnLCAnYXV0aG9ycycsICd1c2VycycsICdob21lJywgJ3RvcCcsICdzdGF0dXMnXS5pbmNsdWRlcyhpZCkpIGNvbnRpbnVlO1xyXG4gICAgICAgICAgICBpZiAoc2Vlbklkcy5oYXMoaWQpKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGltZyA9IGNhcmQucXVlcnlTZWxlY3RvcignaW1nJyk7XHJcbiAgICAgICAgICAgIGlmICghaW1nKSBjb250aW51ZTtcclxuICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gaW1nLmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCBpbWcuZ2V0QXR0cmlidXRlKCdkYXRhLW9yaWdpbmFsJykgfHwgaW1nLmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgJyc7XHJcbiAgICAgICAgICAgIGlmICghY292ZXJVcmwgfHwgY292ZXJVcmwuaW5jbHVkZXMoJ3guZ2lmJykgfHwgY292ZXJVcmwuaW5jbHVkZXMoJ21nY2RuLnh5eicpKSBjb250aW51ZTtcclxuICAgICAgICAgICAgaWYgKGNvdmVyVXJsLnN0YXJ0c1dpdGgoJy8vJykpIGNvdmVyVXJsID0gJ2h0dHBzOicgKyBjb3ZlclVybDtcclxuICAgICAgICAgICAgZWxzZSBpZiAoIWNvdmVyVXJsLnN0YXJ0c1dpdGgoJ2h0dHAnKSAmJiBjb3ZlclVybC5zdGFydHNXaXRoKCcvJykpIGNvdmVyVXJsID0gQkFTRV9VUkwgKyBjb3ZlclVybDtcclxuXHJcbiAgICAgICAgICAgIGxldCB0aXRsZSA9IGNhcmQucXVlcnlTZWxlY3RvcignLnRpdGxlLCBoMywgLmJvb2stdGl0bGUnKT8udGV4dENvbnRlbnQ/LnRyaW0oKSB8fCBpbWcuZ2V0QXR0cmlidXRlKCdhbHQnKT8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgICAgICBpZiAoIXRpdGxlIHx8IHRpdGxlLmxlbmd0aCA8IDIpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgc2Vlbklkcy5hZGQoaWQpO1xyXG4gICAgICAgICAgICBpdGVtcy5wdXNoKHsgaWQsIHRpdGxlLCBjb3ZlclVybCwgdXJsOiBocmVmLnN0YXJ0c1dpdGgoJ2h0dHAnKSA/IGhyZWYgOiBCQVNFX1VSTCArIGhyZWYgfSk7XHJcbiAgICAgICAgfSBjYXRjaCB7IH1cclxuICAgIH1cclxuICAgIHJldHVybiBpdGVtcztcclxufVxyXG5cclxuZnVuY3Rpb24gaGFzTmV4dFBhZ2UoZG9jLCBwYWdlKSB7XHJcbiAgICBmb3IgKGNvbnN0IGxpbmsgb2YgZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJy5wYWdpbmF0aW9uIGEsIC5wYWdlLWxpbmssIGFbaHJlZio9XCJwYWdlPVwiXScpKSB7XHJcbiAgICAgICAgY29uc3QgbWF0Y2ggPSAobGluay5nZXRBdHRyaWJ1dGUoJ2hyZWYnKSB8fCAnJykubWF0Y2goL3BhZ2U9KFxcZCspLyk7XHJcbiAgICAgICAgaWYgKG1hdGNoICYmIHBhcnNlSW50KG1hdGNoWzFdKSA+IHBhZ2UpIHJldHVybiB0cnVlO1xyXG4gICAgfVxyXG4gICAgcmV0dXJuICEhZG9jLnF1ZXJ5U2VsZWN0b3IoJy5wYWdpbmF0aW9uIC5uZXh0Om5vdCguZGlzYWJsZWQpLCBhW3JlbD1cIm5leHRcIl0nKTtcclxufVxyXG5cclxuZnVuY3Rpb24gcGFyc2VDaGFwdGVyc0Zyb21IVE1MKGh0bWwsIG1hbmdhU2x1Zykge1xyXG4gICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpLCBjaGFwdGVycyA9IFtdLCBzZWVuSWRzID0gbmV3IFNldCgpO1xyXG4gICAgbGV0IGNoYXB0ZXJDb250YWluZXIgPSBkb2MucXVlcnlTZWxlY3RvcignI2NoYXB0ZXItbGlzdCwgdWwuY2hhcHRlci1saXN0LCAubGlzdC1jaGFwdGVycycpIHx8IGRvYztcclxuICAgIGxldCBvcmRlckluZGV4ID0gMDtcclxuXHJcbiAgICBmb3IgKGNvbnN0IGxpbmsgb2YgY2hhcHRlckNvbnRhaW5lci5xdWVyeVNlbGVjdG9yQWxsKCdhW2hyZWYqPVwiL2NoYXB0ZXJcIl0nKSkge1xyXG4gICAgICAgIGNvbnN0IGhyZWYgPSBsaW5rLmdldEF0dHJpYnV0ZSgnaHJlZicpIHx8ICcnO1xyXG4gICAgICAgIGlmICghaHJlZi5pbmNsdWRlcyhgLyR7bWFuZ2FTbHVnfS9gKSkgY29udGludWU7XHJcbiAgICAgICAgY29uc3QgY2hhcHRlck1hdGNoID0gaHJlZi5tYXRjaCgvXFwvY2hhcHRlclstIF0/KFtcXGQuXStbYS16MC05LV0qKS9pKTtcclxuICAgICAgICBpZiAoIWNoYXB0ZXJNYXRjaCkgY29udGludWU7XHJcbiAgICAgICAgY29uc3QgY2hhcHRlcklkZW50ID0gY2hhcHRlck1hdGNoWzFdLCBudW1NYXRjaCA9IGNoYXB0ZXJJZGVudC5tYXRjaCgvXihbXFxkLl0rKS8pLCBjaGFwdGVyTnVtYmVyID0gbnVtTWF0Y2ggPyBwYXJzZUZsb2F0KG51bU1hdGNoWzFdKSA6IG9yZGVySW5kZXg7XHJcbiAgICAgICAgY29uc3QgcGF0aE1hdGNoID0gaHJlZi5tYXRjaCgvXFwvKFteXFwvXStcXC9bXlxcL10rKSQvKTtcclxuICAgICAgICBjb25zdCBjaGFwdGVySWQgPSBwYXRoTWF0Y2ggPyBwYXRoTWF0Y2hbMV0gOiBgJHttYW5nYVNsdWd9L2NoYXB0ZXItJHtjaGFwdGVySWRlbnR9YDtcclxuICAgICAgICBpZiAoc2Vlbklkcy5oYXMoY2hhcHRlcklkKSkgY29udGludWU7XHJcbiAgICAgICAgc2Vlbklkcy5hZGQoY2hhcHRlcklkKTtcclxuICAgICAgICBjaGFwdGVycy5wdXNoKHsgaWQ6IGNoYXB0ZXJJZCwgdGl0bGU6IGBDaGFwdGVyICR7Y2hhcHRlcklkZW50fWAsIGNoYXB0ZXJOdW1iZXIsIHVybDogaHJlZi5zdGFydHNXaXRoKCdodHRwJykgPyBocmVmIDogQkFTRV9VUkwgKyBocmVmLCBfb3JkZXJJbmRleDogb3JkZXJJbmRleCB9KTtcclxuICAgICAgICBvcmRlckluZGV4Kys7XHJcbiAgICB9XHJcbiAgICBjaGFwdGVycy5zb3J0KChhLCBiKSA9PiBhLl9vcmRlckluZGV4IC0gYi5fb3JkZXJJbmRleCk7XHJcbiAgICBmb3IgKGNvbnN0IGNoIG9mIGNoYXB0ZXJzKSBkZWxldGUgY2guX29yZGVySW5kZXg7XHJcbiAgICByZXR1cm4gY2hhcHRlcnM7XHJcbn1cclxuXHJcbm1vZHVsZS5leHBvcnRzID0ge1xyXG4gICAgZ2V0SW1hZ2VIZWFkZXJzOiAoKSA9PiAoeyAnUmVmZXJlcic6IEJBU0VfVVJMICsgJy8nLCAnVXNlci1BZ2VudCc6ICdNb3ppbGxhLzUuMCAoV2luZG93cyBOVCAxMC4wOyBXaW42NDsgeDY0KSBBcHBsZVdlYktpdC81MzcuMzYnIH0pLFxyXG5cclxuICAgIGFzeW5jIGdldFBvcHVsYXJNYW5nYShwYWdlKSB7XHJcbiAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGF3YWl0IGZldGNoUGFnZShgJHtCQVNFX1VSTH0vc2VhcmNoP3N0YXR1cz1hbGwmc29ydD12aWV3cyZwYWdlPSR7cGFnZX1gKSk7XHJcbiAgICAgICAgcmV0dXJuIHsgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYyksIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MsIHBhZ2UpIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldExhdGVzdE1hbmdhKHBhZ2UpIHtcclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKGAke0JBU0VfVVJMfS9sYXRlc3Q/cGFnZT0ke3BhZ2V9YCkpO1xyXG4gICAgICAgIHJldHVybiB7IG1hbmdhOiBwYXJzZU1hbmdhTGlzdChkb2MpLCBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jLCBwYWdlKSB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBzZWFyY2hNYW5nYShxdWVyeSwgcGFnZSkge1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhhd2FpdCBmZXRjaFBhZ2UoYCR7QkFTRV9VUkx9L3NlYXJjaD9xPSR7ZW5jb2RlVVJJQ29tcG9uZW50KHF1ZXJ5KX0mcGFnZT0ke3BhZ2V9YCkpO1xyXG4gICAgICAgIHJldHVybiB7IG1hbmdhOiBwYXJzZU1hbmdhTGlzdChkb2MpLCBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jLCBwYWdlKSB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBnZXRNYW5nYURldGFpbHMobWFuZ2FJZCkge1xyXG4gICAgICAgIGxldCB1cmwgPSBtYW5nYUlkLnN0YXJ0c1dpdGgoJ2h0dHAnKSA/IG1hbmdhSWQgOiBtYW5nYUlkLnN0YXJ0c1dpdGgoJy8nKSA/IEJBU0VfVVJMICsgbWFuZ2FJZCA6IGAke0JBU0VfVVJMfS8ke21hbmdhSWR9YDtcclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKHVybCkpO1xyXG5cclxuICAgICAgICBsZXQgdGl0bGUgPSBkb2MucXVlcnlTZWxlY3RvcignaDEsIC5uYW1lLmJveCBoMScpPy50ZXh0Q29udGVudD8udHJpbSgpIHx8IGRvYy5xdWVyeVNlbGVjdG9yKCdtZXRhW3Byb3BlcnR5PVwib2c6dGl0bGVcIl0nKT8uZ2V0QXR0cmlidXRlKCdjb250ZW50Jyk/LnJlcGxhY2UoLyAtIE1hbmdhQnVkZHkkL2ksICcnKSB8fCBtYW5nYUlkO1xyXG4gICAgICAgIGxldCBjb3ZlclVybCA9IGRvYy5xdWVyeVNlbGVjdG9yKCcuaW1nLWNvdmVyIGltZywgLnRodW1iIGltZycpPy5nZXRBdHRyaWJ1dGUoJ2RhdGEtc3JjJykgfHwgZG9jLnF1ZXJ5U2VsZWN0b3IoJy5pbWctY292ZXIgaW1nJyk/LmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgZG9jLnF1ZXJ5U2VsZWN0b3IoJ21ldGFbcHJvcGVydHk9XCJvZzppbWFnZVwiXScpPy5nZXRBdHRyaWJ1dGUoJ2NvbnRlbnQnKSB8fCAnJztcclxuICAgICAgICBpZiAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLy8nKSkgY292ZXJVcmwgPSAnaHR0cHM6JyArIGNvdmVyVXJsO1xyXG4gICAgICAgIGVsc2UgaWYgKGNvdmVyVXJsICYmICFjb3ZlclVybC5zdGFydHNXaXRoKCdodHRwJykpIGNvdmVyVXJsID0gQkFTRV9VUkwgKyBjb3ZlclVybDtcclxuXHJcbiAgICAgICAgY29uc3QgZGVzY3JpcHRpb24gPSBkb2MucXVlcnlTZWxlY3RvcignLnNlY3Rpb24tYm9keS5zdW1tYXJ5IHAsIC5zdW1tYXJ5IHAsIC5kZXNjcmlwdGlvbicpPy50ZXh0Q29udGVudD8udHJpbSgpIHx8IGRvYy5xdWVyeVNlbGVjdG9yKCdtZXRhW25hbWU9XCJkZXNjcmlwdGlvblwiXScpPy5nZXRBdHRyaWJ1dGUoJ2NvbnRlbnQnKSB8fCAnJztcclxuICAgICAgICBjb25zdCBnZW5yZXMgPSBBcnJheS5mcm9tKGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdhW2hyZWYqPVwiL2dlbnJlcy9cIl0nKSkubWFwKGwgPT4gbC50ZXh0Q29udGVudD8udHJpbSgpLnJlcGxhY2UoLywkLywgJycpKS5maWx0ZXIoQm9vbGVhbik7XHJcbiAgICAgICAgbGV0IHN0YXR1cyA9ICd1bmtub3duJztcclxuICAgICAgICBjb25zdCBzdGF0dXNMaW5rID0gZG9jLnF1ZXJ5U2VsZWN0b3IoJ2FbaHJlZio9XCIvc3RhdHVzL1wiXScpO1xyXG4gICAgICAgIGlmIChzdGF0dXNMaW5rKSB7IGNvbnN0IHQgPSBzdGF0dXNMaW5rLnRleHRDb250ZW50Py50b0xvd2VyQ2FzZSgpIHx8ICcnOyBzdGF0dXMgPSB0LmluY2x1ZGVzKCdvbmdvaW5nJykgPyAnb25nb2luZycgOiB0LmluY2x1ZGVzKCdjb21wbGV0ZWQnKSA/ICdjb21wbGV0ZWQnIDogJ3Vua25vd24nOyB9XHJcbiAgICAgICAgY29uc3QgYXV0aG9yID0gZG9jLnF1ZXJ5U2VsZWN0b3IoJ2FbaHJlZio9XCIvYXV0aG9ycy9cIl0nKT8udGV4dENvbnRlbnQ/LnRyaW0oKSB8fCAnVW5rbm93bic7XHJcblxyXG4gICAgICAgIHJldHVybiB7IGlkOiBtYW5nYUlkLCB0aXRsZSwgY292ZXJVcmwsIGF1dGhvciwgYXJ0aXN0OiBhdXRob3IsIGRlc2NyaXB0aW9uLCBzdGF0dXMsIGdlbnJlcywgdXJsIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldENoYXB0ZXJMaXN0KG1hbmdhSWQpIHtcclxuICAgICAgICBsZXQgdXJsID0gbWFuZ2FJZC5zdGFydHNXaXRoKCdodHRwJykgPyBtYW5nYUlkIDogbWFuZ2FJZC5zdGFydHNXaXRoKCcvJykgPyBCQVNFX1VSTCArIG1hbmdhSWQgOiBgJHtCQVNFX1VSTH0vJHttYW5nYUlkfWA7XHJcbiAgICAgICAgY29uc3QgbWFuZ2FTbHVnID0gbWFuZ2FJZC5yZXBsYWNlKC9eXFwvLywgJycpLnNwbGl0KCcvJylbMF07XHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG5cclxuICAgICAgICAvLyBUcnkgQVBJIGZpcnN0XHJcbiAgICAgICAgY29uc3QgYm9va0lkTWF0Y2ggPSBodG1sLm1hdGNoKC92YXJcXHMrYm9va0lkXFxzKj1cXHMqKFxcZCspLyk7XHJcbiAgICAgICAgaWYgKGJvb2tJZE1hdGNoKSB7XHJcbiAgICAgICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBhcGlVcmwgPSBgJHtCQVNFX1VSTH0vYXBpL21hbmdhLyR7Ym9va0lkTWF0Y2hbMV19L2NoYXB0ZXJzYDtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgZmV0Y2goYXBpVXJsLCB7IGhlYWRlcnM6IHsgJ0FjY2VwdCc6ICdhcHBsaWNhdGlvbi9qc29uLCB0ZXh0L2h0bWwsICovKicsICdSZWZlcmVyJzogdXJsLCAnWC1SZXF1ZXN0ZWQtV2l0aCc6ICdYTUxIdHRwUmVxdWVzdCcgfSB9KTtcclxuICAgICAgICAgICAgICAgIGlmIChyZXNwb25zZS5vaykge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IGNvbnRlbnRUeXBlID0gcmVzcG9uc2UuaGVhZGVycy5nZXQoJ2NvbnRlbnQtdHlwZScpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgICAgIGlmIChjb250ZW50VHlwZS5pbmNsdWRlcygnYXBwbGljYXRpb24vanNvbicpKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGRhdGEgPSBhd2FpdCByZXNwb25zZS5qc29uKCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGlmIChBcnJheS5pc0FycmF5KGRhdGEpICYmIGRhdGEubGVuZ3RoID4gMCkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIGRhdGEubWFwKChjaCwgaSkgPT4ge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJJZCA9IGNoLnNsdWcgfHwgY2guaWQgfHwgYCR7bWFuZ2FTbHVnfS9jaGFwdGVyLSR7Y2gubnVtYmVyfWA7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgY2hhcHRlcklkZW50ID0gU3RyaW5nKGNoLm51bWJlciB8fCBjaC5jaGFwdGVyTnVtYmVyIHx8IGkpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IG51bU1hdGNoID0gY2hhcHRlcklkZW50Lm1hdGNoKC9eKFtcXGQuXSspLyk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIHsgaWQ6IGAke21hbmdhU2x1Z30vJHtjaGFwdGVySWR9YCwgdGl0bGU6IGNoLnRpdGxlIHx8IGBDaGFwdGVyICR7Y2hhcHRlcklkZW50fWAsIGNoYXB0ZXJOdW1iZXI6IG51bU1hdGNoID8gcGFyc2VGbG9hdChudW1NYXRjaFsxXSkgOiBpLCB1cmw6IGAke0JBU0VfVVJMfS8ke21hbmdhU2x1Z30vJHtjaGFwdGVySWR9YCB9O1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgfSk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBodG1sRnJhZ21lbnQgPSBhd2FpdCByZXNwb25zZS50ZXh0KCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJzID0gcGFyc2VDaGFwdGVyc0Zyb21IVE1MKGh0bWxGcmFnbWVudCwgbWFuZ2FTbHVnKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgaWYgKGNoYXB0ZXJzLmxlbmd0aCA+IDApIHJldHVybiBjaGFwdGVycztcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH0gY2F0Y2ggeyB9XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHJldHVybiBwYXJzZUNoYXB0ZXJzRnJvbUhUTUwoaHRtbCwgbWFuZ2FTbHVnKTtcclxuICAgIH0sXHJcblxyXG4gICAgYXN5bmMgZ2V0Q2hhcHRlclBhZ2VzKGNoYXB0ZXJJZCkge1xyXG4gICAgICAgIGxldCB1cmwgPSBjaGFwdGVySWQuc3RhcnRzV2l0aCgnaHR0cCcpID8gY2hhcHRlcklkIDogY2hhcHRlcklkLnN0YXJ0c1dpdGgoJy8nKSA/IEJBU0VfVVJMICsgY2hhcHRlcklkIDogYCR7QkFTRV9VUkx9LyR7Y2hhcHRlcklkfWA7XHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgIGNvbnN0IHBhZ2VzID0gW10sIHNlZW4gPSBuZXcgU2V0KCk7XHJcblxyXG4gICAgICAgIC8vIFByaW1hcnk6IGNoYXBJbWFnZXMgdmFyaWFibGVcclxuICAgICAgICBjb25zdCBjaGFwSW1hZ2VzTWF0Y2ggPSBodG1sLm1hdGNoKC9jaGFwSW1hZ2VzXFxzKj1cXHMqW1wiJ10oW15cIiddKylbXCInXS8pO1xyXG4gICAgICAgIGlmIChjaGFwSW1hZ2VzTWF0Y2g/LlsxXSkge1xyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGltZyBvZiBjaGFwSW1hZ2VzTWF0Y2hbMV0uc3BsaXQoJywnKSkge1xyXG4gICAgICAgICAgICAgICAgbGV0IHNyYyA9IGltZy50cmltKCk7XHJcbiAgICAgICAgICAgICAgICBpZiAoIXNyYykgY29udGludWU7XHJcbiAgICAgICAgICAgICAgICBpZiAoc3JjLnN0YXJ0c1dpdGgoJy8vJykpIHNyYyA9ICdodHRwczonICsgc3JjO1xyXG4gICAgICAgICAgICAgICAgaWYgKCFzcmMuc3RhcnRzV2l0aCgnaHR0cCcpIHx8IHNyYy5pbmNsdWRlcygneC5naWYnKSB8fCBzcmMuaW5jbHVkZXMoJ21nY2RuLnh5eicpIHx8IHNlZW4uaGFzKHNyYykpIGNvbnRpbnVlO1xyXG4gICAgICAgICAgICAgICAgc2Vlbi5hZGQoc3JjKTsgcGFnZXMucHVzaChzcmMpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmIChwYWdlcy5sZW5ndGggPiAwKSByZXR1cm4gcGFnZXM7XHJcblxyXG4gICAgICAgIC8vIEZhbGxiYWNrOiBET01cclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcbiAgICAgICAgZm9yIChjb25zdCBpbWcgb2YgZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJy5jaGFwdGVyLWltYWdlIGltZywgZGl2W2lkXj1cImltZy1wYWdlXCJdIGltZywgLnJlYWRpbmctY29udGVudCBpbWcnKSkge1xyXG4gICAgICAgICAgICBsZXQgc3JjID0gaW1nLmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCBpbWcuZ2V0QXR0cmlidXRlKCdzcmMnKSB8fCAnJztcclxuICAgICAgICAgICAgaWYgKCFzcmMgfHwgc3JjLmluY2x1ZGVzKCd4LmdpZicpIHx8IHNyYy5pbmNsdWRlcygnbWdjZG4ueHl6JykgfHwgIXNyYy5zdGFydHNXaXRoKCdodHRwJykgfHwgc2Vlbi5oYXMoc3JjKSkgY29udGludWU7XHJcbiAgICAgICAgICAgIHNlZW4uYWRkKHNyYyk7IHBhZ2VzLnB1c2goc3JjKTtcclxuICAgICAgICB9XHJcbiAgICAgICAgcmV0dXJuIHBhZ2VzO1xyXG4gICAgfSxcclxuXHJcbiAgICBub3JtYWxpemVUYWNoaVVSTDogKHJhd0lkKSA9PiByYXdJZC5yZXBsYWNlKC9eXFwvLywgJycpLnNwbGl0KCcvJylbMF0sXHJcbiAgICBnZXRUYWNoaXlvbWlTb3VyY2VOYW1lczogKCkgPT4gWydNYW5nYUJ1ZGR5JywgJ01hbmdhYnVkZHknLCAnbWFuZ2FidWRkeSddLFxyXG59O1xyXG4iXSwKICAibWFwcGluZ3MiOiAiOzs7Ozs7QUFBQTtBQUFBLDJCQUFBQSxVQUFBQyxTQUFBO0FBZUEsYUFBU0MsT0FBTSxJQUFJO0FBQ2YsYUFBTyxJQUFJLFFBQVEsYUFBVyxXQUFXLFNBQVMsRUFBRSxDQUFDO0FBQUEsSUFDekQ7QUFRQSxhQUFTLGNBQWMsTUFBTTtBQUN6QixhQUFPLEtBQUssVUFBVSxLQUFLLEVBQ3RCLFFBQVEsb0JBQW9CLEVBQUUsRUFDOUIsUUFBUSxTQUFTLEdBQUc7QUFBQSxJQUM3QjtBQVFBLGFBQVNDLGNBQWEsTUFBTTtBQUN4QixZQUFNLGtCQUFrQixPQUFPLGNBQWMsY0FBYyxZQUFZO0FBQ3ZFLFVBQUksaUJBQWlCO0FBQ2pCLGVBQU8sZ0JBQWdCLElBQUk7QUFBQSxNQUMvQjtBQUVBLFlBQU0sU0FBUyxJQUFJLFVBQVU7QUFDN0IsYUFBTyxPQUFPLGdCQUFnQixNQUFNLFdBQVc7QUFBQSxJQUNuRDtBQVFBLGFBQVMsT0FBTyxLQUFLLFNBQVM7QUFDMUIsVUFBSSxDQUFDO0FBQUssZUFBTztBQUNqQixVQUFJLElBQUksV0FBVyxJQUFJO0FBQUcsZUFBTyxXQUFXO0FBQzVDLFVBQUksSUFBSSxXQUFXLEdBQUc7QUFBRyxlQUFPLFVBQVU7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
