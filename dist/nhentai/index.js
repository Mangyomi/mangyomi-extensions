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

// sources/nhentai/source.js
var { delay, parseHTMLDoc, createRateLimiter } = require_BaseSource();
var BASE_URL = "https://nhentai.net";
var rateLimiter = createRateLimiter(500);
async function fetchPage(url, retries = 2, useBrowser = false) {
  await rateLimiter.wait();
  if (useBrowser && typeof browserFetch === "function") {
    console.log("[NHentai] Using browserFetch for:", url);
    const response = await browserFetch(url);
    if (!response.ok)
      throw new Error(`HTTP ${response.status}: browserFetch failed`);
    return response.text();
  }
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        "Referer": BASE_URL + "/"
      }
    });
    if (response.status === 429) {
      if (retries > 0) {
        console.warn(`[NHentai] Rate limited, waiting 2s...`);
        await delay(2e3 + Math.random() * 1e3);
        return fetchPage(url, retries - 1);
      }
      throw new Error("HTTP 429: Too Many Requests");
    }
    if (response.status === 522 || response.status === 403 || response.status === 401 || response.status === 503) {
      let body = "";
      try {
        body = await response.text();
      } catch {
      }
      if (body.includes("cf-browser-verification") || body.includes("Just a moment") || response.status === 522) {
        if (typeof browserFetch === "function") {
          console.log("[NHentai] Cloudflare detected, using browserFetch...");
          return fetchPage(url, retries, true);
        }
        if (typeof requestCloudflareSession === "function") {
          console.log("[NHentai] Requesting Cloudflare session...");
          const result = await requestCloudflareSession(url);
          if (result.success) {
            await delay(500);
            return fetchPage(url, retries);
          }
        }
      }
      throw new Error(`HTTP ${response.status}: Cloudflare or server error`);
    }
    if (!response.ok)
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    return response.text();
  } catch (error) {
    if (retries > 0 && typeof browserFetch === "function") {
      console.log("[NHentai] Connection error, trying browserFetch:", error.message);
      return fetchPage(url, retries - 1, true);
    }
    if (retries > 0 && error.cause?.code === "ECONNRESET") {
      await delay(1e3);
      return fetchPage(url, retries - 1);
    }
    throw error;
  }
}
function parseGalleryList(doc) {
  const items = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const gallery of doc.querySelectorAll(".gallery")) {
    try {
      const linkEl = gallery.querySelector('a.cover[href*="/g/"]');
      if (!linkEl)
        continue;
      const href = linkEl.href || linkEl.getAttribute("href") || "";
      const match = href.match(/\/g\/(\d+)/);
      if (!match)
        continue;
      const id = match[1];
      if (seenIds.has(id))
        continue;
      seenIds.add(id);
      const imgEl = gallery.querySelector("img");
      const captionEl = gallery.querySelector(".caption");
      const title = captionEl?.textContent?.trim() || `Gallery ${id}`;
      let coverUrl = imgEl?.getAttribute("data-src") || imgEl?.src || "";
      if (coverUrl.startsWith("//"))
        coverUrl = "https:" + coverUrl;
      if (coverUrl) {
        items.push({ id, title: title.replace(/\s+/g, " ").trim(), coverUrl, url: `${BASE_URL}/g/${id}/` });
      }
    } catch {
    }
  }
  return items;
}
function hasNextPage(doc) {
  return !!doc.querySelector(".pagination a.next");
}
module.exports = {
  normalizeTachiURL(rawId, title) {
    const match = rawId.match(/(\d{5,7})/);
    return match ? match[1] : rawId;
  },
  getTachiyomiSourceNames: () => ["nhentai", "NHentai", "nHentai"],
  getImageHeaders: () => ({ "Referer": BASE_URL + "/" }),
  getFilters: () => [
    {
      id: "sort",
      label: "Sort By",
      type: "select",
      default: "",
      options: [
        { value: "", label: "Recent" },
        { value: "popular-today", label: "Popular Today" },
        { value: "popular-week", label: "Popular This Week" },
        { value: "popular", label: "Popular All Time" }
      ]
    }
  ],
  async getPopularManga(page, filters = {}) {
    const sort = filters.sort || "popular";
    let url = `${BASE_URL}/search/?q=english&page=${page}`;
    if (sort)
      url += `&sort=${sort}`;
    const doc = parseHTMLDoc(await fetchPage(url));
    return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
  },
  async getLatestManga(page, filters = {}) {
    const sort = filters.sort || "";
    let url = `${BASE_URL}/search/?q=english&page=${page}`;
    if (sort)
      url += `&sort=${sort}`;
    const doc = parseHTMLDoc(await fetchPage(url));
    return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
  },
  async searchManga(query, page, filters = {}) {
    const sort = filters.sort || "";
    let url = `${BASE_URL}/search/?q=${encodeURIComponent(query)}&page=${page}`;
    if (sort)
      url += `&sort=${sort}`;
    const doc = parseHTMLDoc(await fetchPage(url));
    return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
  },
  async getMangaDetails(mangaId) {
    const url = `${BASE_URL}/g/${mangaId}/`;
    const doc = parseHTMLDoc(await fetchPage(url));
    const title = doc.querySelector("h1.title .pretty")?.textContent?.trim() || `Gallery ${mangaId}`;
    let coverUrl = doc.querySelector("#cover img")?.getAttribute("data-src") || doc.querySelector("#cover img")?.src || "";
    if (coverUrl.startsWith("//"))
      coverUrl = "https:" + coverUrl;
    let artist = "", group = "", parody = "", language = "english", pageCount = 0, category = "";
    const genres = [];
    for (const container of doc.querySelectorAll("#tags .tag-container")) {
      const fieldText = container.textContent?.toLowerCase() || "";
      const tags = Array.from(container.querySelectorAll(".tag .name")).map((el) => el.textContent?.trim()).filter(Boolean);
      if (fieldText.includes("parodies:"))
        parody = tags.join(", ");
      else if (fieldText.includes("tags:"))
        genres.push(...tags);
      else if (fieldText.includes("artists:"))
        artist = tags.join(", ");
      else if (fieldText.includes("groups:"))
        group = tags.join(", ");
      else if (fieldText.includes("languages:")) {
        const lang = tags.find((t) => t !== "translated");
        if (lang)
          language = lang;
      } else if (fieldText.includes("categories:"))
        category = tags.join(", ");
      else if (fieldText.includes("pages:")) {
        pageCount = parseInt(container.querySelector(".tag .name")?.textContent || "0", 10);
      }
    }
    return {
      id: mangaId,
      title,
      coverUrl,
      author: artist || group || "Unknown",
      artist: artist || "Unknown",
      description: parody ? `Parody: ${parody}` : "",
      details: [
        { label: "Pages", value: pageCount },
        { label: "Language", value: language.charAt(0).toUpperCase() + language.slice(1) },
        { label: "Category", value: category }
      ],
      status: "completed",
      genres,
      url
    };
  },
  async getChapterList(mangaId) {
    return [{ id: mangaId, title: "Full Gallery", chapterNumber: 1, url: `${BASE_URL}/g/${mangaId}/1/` }];
  },
  async getChapterPages(chapterId) {
    const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/g/${chapterId}/`));
    const pages = [];
    for (const thumb of doc.querySelectorAll(".thumb-container .gallerythumb img.lazyload")) {
      let thumbUrl = thumb.getAttribute("data-src") || thumb.src || "";
      if (thumbUrl.startsWith("data:")) {
        const noscript = thumb.closest(".thumb-container")?.querySelector("noscript");
        if (noscript) {
          const match = noscript.innerHTML.match(/src="([^"]+)"/);
          if (match)
            thumbUrl = match[1];
        }
      }
      if (thumbUrl.startsWith("//"))
        thumbUrl = "https:" + thumbUrl;
      if (!thumbUrl || thumbUrl.startsWith("data:"))
        continue;
      let fullUrl = thumbUrl.replace(/\.(jpg|png|gif|webp)\.\1$/i, ".$1");
      fullUrl = fullUrl.replace(/\/\/t(\d+)\.nhentai\.net/, "//i$1.nhentai.net").replace(/(\d+)t\.(jpg|png|gif|webp)(?:\.(jpg|png|gif|webp))*$/i, "$1.$2");
      pages.push(fullUrl);
    }
    return pages;
  }
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vbGliL2NvcmUvQmFzZVNvdXJjZS5qcyIsICIuLi8uLi9zb3VyY2VzL25oZW50YWkvc291cmNlLmpzIl0sCiAgInNvdXJjZXNDb250ZW50IjogWyIvKipcclxuICogQGZpbGVvdmVydmlldyBDb3JlIHV0aWxpdGllcyBzaGFyZWQgYWNyb3NzIGFsbCBleHRlbnNpb25zLlxyXG4gKiBUaGVzZSBhcmUgdHJ1bHkgY29tbW9uIGhlbHBlcnMgLSBOT1QgdGhlIG1haW4gZXh0ZW5zaW9uIGxvZ2ljLlxyXG4gKiBFYWNoIGV4dGVuc2lvbiBpbXBsZW1lbnRzIGl0cyBvd24gbWV0aG9kcywgaW1wb3J0aW5nIHV0aWxpdGllcyBhcyBuZWVkZWQuXHJcbiAqL1xyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIFV0aWxpdHkgRnVuY3Rpb25zIChjYW4gYmUgaW1wb3J0ZWQgYnkgZXh0ZW5zaW9ucylcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogRGVsYXkgZXhlY3V0aW9uIGZvciBzcGVjaWZpZWQgbWlsbGlzZWNvbmRzLlxyXG4gKiBAcGFyYW0ge251bWJlcn0gbXMgLSBNaWxsaXNlY29uZHMgdG8gd2FpdFxyXG4gKiBAcmV0dXJucyB7UHJvbWlzZTx2b2lkPn1cclxuICovXHJcbmZ1bmN0aW9uIGRlbGF5KG1zKSB7XHJcbiAgICByZXR1cm4gbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIG1zKSk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBOb3JtYWxpemUgZGlhY3JpdGljcyBpbiBzbHVncyAoXHUwMEU0XHUyMTkyYSwgXHUwMEY2XHUyMTkybywgXHUwMEZDXHUyMTkydSwgZXRjLilcclxuICogRml4ZXMgYnJva2VuIHNsdWdzIHdoZXJlIHNwZWNpYWwgY2hhcmFjdGVycyBhcmUgc3RyaXBwZWQgaW5zdGVhZCBvZiBub3JtYWxpemVkLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gc2x1ZyAtIFJhdyBzbHVnXHJcbiAqIEByZXR1cm5zIHtzdHJpbmd9IC0gTm9ybWFsaXplZCBzbHVnXHJcbiAqL1xyXG5mdW5jdGlvbiBub3JtYWxpemVTbHVnKHNsdWcpIHtcclxuICAgIHJldHVybiBzbHVnLm5vcm1hbGl6ZSgnTkZEJylcclxuICAgICAgICAucmVwbGFjZSgvW1xcdTAzMDAtXFx1MDM2Zl0vZywgJycpIC8vIFJlbW92ZSBkaWFjcml0aWNhbCBtYXJrc1xyXG4gICAgICAgIC5yZXBsYWNlKC9bXHUyMDE0XHUyMDEzXS9nLCAnLScpOyAvLyBIYW5kbGUgZW0tZGFzaC9lbi1kYXNoXHJcbn1cclxuXHJcbi8qKlxyXG4gKiBQYXJzZSBIVE1MIHN0cmluZyBpbnRvIGEgRE9NIGRvY3VtZW50LlxyXG4gKiBVc2VzIHNhbmRib3gtcHJvdmlkZWQgcGFyc2VIVE1MIG9yIGZhbGxzIGJhY2sgdG8gRE9NUGFyc2VyLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gaHRtbCAtIEhUTUwgc3RyaW5nIHRvIHBhcnNlXHJcbiAqIEByZXR1cm5zIHtEb2N1bWVudH1cclxuICovXHJcbmZ1bmN0aW9uIHBhcnNlSFRNTERvYyhodG1sKSB7XHJcbiAgICBjb25zdCBnbG9iYWxQYXJzZUhUTUwgPSB0eXBlb2YgcGFyc2VIVE1MICE9PSAndW5kZWZpbmVkJyA/IHBhcnNlSFRNTCA6IG51bGw7XHJcbiAgICBpZiAoZ2xvYmFsUGFyc2VIVE1MKSB7XHJcbiAgICAgICAgcmV0dXJuIGdsb2JhbFBhcnNlSFRNTChodG1sKTtcclxuICAgIH1cclxuICAgIC8vIEZhbGxiYWNrIGZvciBub24tc2FuZGJveGVkIGVudmlyb25tZW50cyAoZGV2ZWxvcG1lbnQpXHJcbiAgICBjb25zdCBwYXJzZXIgPSBuZXcgRE9NUGFyc2VyKCk7XHJcbiAgICByZXR1cm4gcGFyc2VyLnBhcnNlRnJvbVN0cmluZyhodG1sLCAndGV4dC9odG1sJyk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBGaXggcHJvdG9jb2wtcmVsYXRpdmUgb3IgcmVsYXRpdmUgVVJMcy5cclxuICogQHBhcmFtIHtzdHJpbmd9IHVybCAtIFVSTCB0byBmaXhcclxuICogQHBhcmFtIHtzdHJpbmd9IGJhc2VVcmwgLSBCYXNlIFVSTCBmb3IgcmVsYXRpdmUgcGF0aHNcclxuICogQHJldHVybnMge3N0cmluZ31cclxuICovXHJcbmZ1bmN0aW9uIGZpeFVybCh1cmwsIGJhc2VVcmwpIHtcclxuICAgIGlmICghdXJsKSByZXR1cm4gJyc7XHJcbiAgICBpZiAodXJsLnN0YXJ0c1dpdGgoJy8vJykpIHJldHVybiAnaHR0cHM6JyArIHVybDtcclxuICAgIGlmICh1cmwuc3RhcnRzV2l0aCgnLycpKSByZXR1cm4gYmFzZVVybCArIHVybDtcclxuICAgIHJldHVybiB1cmw7XHJcbn1cclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBBZCBGaWx0ZXJpbmcgUGF0dGVybnNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG4vKipcclxuICogQ29tbW9uIGFkIG5ldHdvcmsgVVJMIHBhdHRlcm5zIHRvIGZpbHRlciBvdXQuXHJcbiAqL1xyXG5jb25zdCBBRF9VUkxfUEFUVEVSTlMgPSBbXHJcbiAgICAnZG91YmxlY2xpY2snLFxyXG4gICAgJ2dvb2dsZXN5bmRpY2F0aW9uJyxcclxuICAgICdhZHNlcnZpY2UnLFxyXG4gICAgJ2FtYXpvbi1hZHN5c3RlbScsXHJcbiAgICAnYWRzLicsXHJcbiAgICAnYmFubmVyJyxcclxuICAgICdzb3VsbWF0ZScsXHJcbiAgICAnd2Vibm92ZWwnLFxyXG4gICAgJ2RhdGluZycsXHJcbiAgICAnYmV0dGluZycsXHJcbiAgICAnY2FzaW5vJyxcclxuXTtcclxuXHJcbi8qKlxyXG4gKiBDaGVjayBpZiBVUkwgaXMgbGlrZWx5IGFuIGFkLlxyXG4gKiBAcGFyYW0ge3N0cmluZ30gdXJsIC0gVVJMIHRvIGNoZWNrXHJcbiAqIEByZXR1cm5zIHtib29sZWFufVxyXG4gKi9cclxuZnVuY3Rpb24gaXNBZFVybCh1cmwpIHtcclxuICAgIGNvbnN0IGxvd2VyID0gdXJsLnRvTG93ZXJDYXNlKCk7XHJcbiAgICByZXR1cm4gQURfVVJMX1BBVFRFUk5TLnNvbWUocGF0dGVybiA9PiBsb3dlci5pbmNsdWRlcyhwYXR0ZXJuKSk7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBDb21tb24gYWQtcmVsYXRlZCBIVE1MIGNvbnRlbnQgcGF0dGVybnMuXHJcbiAqL1xyXG5jb25zdCBBRF9DT05URU5UX1BBVFRFUk5TID0gW1xyXG4gICAgJ2FkdmVydGlzZW1lbnQnLFxyXG4gICAgJ3Nwb25zb3InLFxyXG4gICAgJ3Byb21vdGVkJyxcclxuICAgICdzb3VsbWF0ZScsXHJcbiAgICAnZGF0aW5nJyxcclxuXTtcclxuXHJcbi8qKlxyXG4gKiBDaGVjayBpZiBlbGVtZW50IGlzIGxpa2VseSBhbiBhZCBiYXNlZCBvbiBjb250ZW50L2NsYXNzLlxyXG4gKiBAcGFyYW0ge0VsZW1lbnR9IGVsIC0gRWxlbWVudCB0byBjaGVja1xyXG4gKiBAcmV0dXJucyB7Ym9vbGVhbn1cclxuICovXHJcbmZ1bmN0aW9uIGlzQWRFbGVtZW50KGVsKSB7XHJcbiAgICBjb25zdCBodG1sID0gZWwuaW5uZXJIVE1MPy50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG4gICAgY29uc3QgY2xhc3NOYW1lID0gZWwuY2xhc3NOYW1lPy50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG5cclxuICAgIGlmIChjbGFzc05hbWUuaW5jbHVkZXMoJ2FkJykpIHJldHVybiB0cnVlO1xyXG4gICAgcmV0dXJuIEFEX0NPTlRFTlRfUEFUVEVSTlMuc29tZShwYXR0ZXJuID0+IGh0bWwuaW5jbHVkZXMocGF0dGVybikpO1xyXG59XHJcblxyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuLy8gUmF0ZSBMaW1pdGluZ1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbi8qKlxyXG4gKiBDcmVhdGUgYSByYXRlIGxpbWl0ZXIgZm9yIGEgc291cmNlLlxyXG4gKiBAcGFyYW0ge251bWJlcn0gbWluSW50ZXJ2YWwgLSBNaW5pbXVtIG1pbGxpc2Vjb25kcyBiZXR3ZWVuIHJlcXVlc3RzXHJcbiAqIEByZXR1cm5zIHt7d2FpdDogKCkgPT4gUHJvbWlzZTx2b2lkPn19XHJcbiAqL1xyXG5mdW5jdGlvbiBjcmVhdGVSYXRlTGltaXRlcihtaW5JbnRlcnZhbCA9IDYwMCkge1xyXG4gICAgbGV0IGxhc3RSZXF1ZXN0VGltZSA9IDA7XHJcblxyXG4gICAgcmV0dXJuIHtcclxuICAgICAgICBhc3luYyB3YWl0KCkge1xyXG4gICAgICAgICAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xyXG4gICAgICAgICAgICBjb25zdCB0aW1lU2luY2VMYXN0ID0gbm93IC0gbGFzdFJlcXVlc3RUaW1lO1xyXG4gICAgICAgICAgICBpZiAodGltZVNpbmNlTGFzdCA8IG1pbkludGVydmFsKSB7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheShtaW5JbnRlcnZhbCAtIHRpbWVTaW5jZUxhc3QpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGxhc3RSZXF1ZXN0VGltZSA9IERhdGUubm93KCk7XHJcbiAgICAgICAgfVxyXG4gICAgfTtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIEV4cG9ydHNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuICAgIC8vIFV0aWxpdGllc1xyXG4gICAgZGVsYXksXHJcbiAgICBub3JtYWxpemVTbHVnLFxyXG4gICAgcGFyc2VIVE1MRG9jLFxyXG4gICAgZml4VXJsLFxyXG5cclxuICAgIC8vIEFkIGZpbHRlcmluZ1xyXG4gICAgQURfVVJMX1BBVFRFUk5TLFxyXG4gICAgQURfQ09OVEVOVF9QQVRURVJOUyxcclxuICAgIGlzQWRVcmwsXHJcbiAgICBpc0FkRWxlbWVudCxcclxuXHJcbiAgICAvLyBSYXRlIGxpbWl0aW5nXHJcbiAgICBjcmVhdGVSYXRlTGltaXRlcixcclxufTtcclxuIiwgIi8qKlxyXG4gKiBOSGVudGFpIHNvdXJjZSAtIHVuaXF1ZSBleHRlbnNpb25cclxuICogVXNlcyBnYWxsZXJ5LWJhc2VkIHN0cnVjdHVyZSB3aXRoIHBhZ2UgY29udmVyc2lvbiBsb2dpY1xyXG4gKi9cclxuXHJcbmNvbnN0IHsgZGVsYXksIHBhcnNlSFRNTERvYywgY3JlYXRlUmF0ZUxpbWl0ZXIgfSA9IHJlcXVpcmUoJy4uLy4uL2xpYi9jb3JlL0Jhc2VTb3VyY2UnKTtcclxuXHJcbmNvbnN0IEJBU0VfVVJMID0gJ2h0dHBzOi8vbmhlbnRhaS5uZXQnO1xyXG5jb25zdCBUSFVNQl9DRE4gPSAnaHR0cHM6Ly90My5uaGVudGFpLm5ldCc7XHJcbmNvbnN0IElNQUdFX0NETiA9ICdodHRwczovL2kzLm5oZW50YWkubmV0JztcclxuXHJcbmNvbnN0IHJhdGVMaW1pdGVyID0gY3JlYXRlUmF0ZUxpbWl0ZXIoNTAwKTtcclxuXHJcbi8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PVxyXG4vLyBIVFRQIENsaWVudCB3aXRoIENsb3VkZmxhcmUgSGFuZGxpbmdcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5hc3luYyBmdW5jdGlvbiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzID0gMiwgdXNlQnJvd3NlciA9IGZhbHNlKSB7XHJcbiAgICBhd2FpdCByYXRlTGltaXRlci53YWl0KCk7XHJcblxyXG4gICAgaWYgKHVzZUJyb3dzZXIgJiYgdHlwZW9mIGJyb3dzZXJGZXRjaCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgIGNvbnNvbGUubG9nKCdbTkhlbnRhaV0gVXNpbmcgYnJvd3NlckZldGNoIGZvcjonLCB1cmwpO1xyXG4gICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgYnJvd3NlckZldGNoKHVybCk7XHJcbiAgICAgICAgaWYgKCFyZXNwb25zZS5vaykgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzcG9uc2Uuc3RhdHVzfTogYnJvd3NlckZldGNoIGZhaWxlZGApO1xyXG4gICAgICAgIHJldHVybiByZXNwb25zZS50ZXh0KCk7XHJcbiAgICB9XHJcblxyXG4gICAgdHJ5IHtcclxuICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGZldGNoKHVybCwge1xyXG4gICAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgICAgICAnVXNlci1BZ2VudCc6ICdNb3ppbGxhLzUuMCAoV2luZG93cyBOVCAxMC4wOyBXaW42NDsgeDY0KSBBcHBsZVdlYktpdC81MzcuMzYgKEtIVE1MLCBsaWtlIEdlY2tvKSBDaHJvbWUvMTIwLjAuMC4wIFNhZmFyaS81MzcuMzYnLFxyXG4gICAgICAgICAgICAgICAgJ0FjY2VwdCc6ICd0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLGFwcGxpY2F0aW9uL3htbDtxPTAuOSxpbWFnZS93ZWJwLCovKjtxPTAuOCcsXHJcbiAgICAgICAgICAgICAgICAnQWNjZXB0LUxhbmd1YWdlJzogJ2VuLVVTLGVuO3E9MC41JyxcclxuICAgICAgICAgICAgICAgICdSZWZlcmVyJzogQkFTRV9VUkwgKyAnLycsXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgfSk7XHJcblxyXG4gICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDQyOSkge1xyXG4gICAgICAgICAgICBpZiAocmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgIGNvbnNvbGUud2FybihgW05IZW50YWldIFJhdGUgbGltaXRlZCwgd2FpdGluZyAycy4uLmApO1xyXG4gICAgICAgICAgICAgICAgYXdhaXQgZGVsYXkoMjAwMCArIE1hdGgucmFuZG9tKCkgKiAxMDAwKTtcclxuICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKCdIVFRQIDQyOTogVG9vIE1hbnkgUmVxdWVzdHMnKTtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDUyMiB8fCByZXNwb25zZS5zdGF0dXMgPT09IDQwMyB8fCByZXNwb25zZS5zdGF0dXMgPT09IDQwMSB8fCByZXNwb25zZS5zdGF0dXMgPT09IDUwMykge1xyXG4gICAgICAgICAgICBsZXQgYm9keSA9ICcnO1xyXG4gICAgICAgICAgICB0cnkgeyBib2R5ID0gYXdhaXQgcmVzcG9uc2UudGV4dCgpOyB9IGNhdGNoIHsgfVxyXG5cclxuICAgICAgICAgICAgaWYgKGJvZHkuaW5jbHVkZXMoJ2NmLWJyb3dzZXItdmVyaWZpY2F0aW9uJykgfHwgYm9keS5pbmNsdWRlcygnSnVzdCBhIG1vbWVudCcpIHx8IHJlc3BvbnNlLnN0YXR1cyA9PT0gNTIyKSB7XHJcbiAgICAgICAgICAgICAgICBpZiAodHlwZW9mIGJyb3dzZXJGZXRjaCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnNvbGUubG9nKCdbTkhlbnRhaV0gQ2xvdWRmbGFyZSBkZXRlY3RlZCwgdXNpbmcgYnJvd3NlckZldGNoLi4uJyk7XHJcbiAgICAgICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMsIHRydWUpO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgaWYgKHR5cGVvZiByZXF1ZXN0Q2xvdWRmbGFyZVNlc3Npb24gPT09ICdmdW5jdGlvbicpIHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zb2xlLmxvZygnW05IZW50YWldIFJlcXVlc3RpbmcgQ2xvdWRmbGFyZSBzZXNzaW9uLi4uJyk7XHJcbiAgICAgICAgICAgICAgICAgICAgY29uc3QgcmVzdWx0ID0gYXdhaXQgcmVxdWVzdENsb3VkZmxhcmVTZXNzaW9uKHVybCk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKHJlc3VsdC5zdWNjZXNzKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDUwMCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzKTtcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzcG9uc2Uuc3RhdHVzfTogQ2xvdWRmbGFyZSBvciBzZXJ2ZXIgZXJyb3JgKTtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGlmICghcmVzcG9uc2Uub2spIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c306ICR7cmVzcG9uc2Uuc3RhdHVzVGV4dH1gKTtcclxuICAgICAgICByZXR1cm4gcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgICAgICBpZiAocmV0cmllcyA+IDAgJiYgdHlwZW9mIGJyb3dzZXJGZXRjaCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZygnW05IZW50YWldIENvbm5lY3Rpb24gZXJyb3IsIHRyeWluZyBicm93c2VyRmV0Y2g6JywgZXJyb3IubWVzc2FnZSk7XHJcbiAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSwgdHJ1ZSk7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmIChyZXRyaWVzID4gMCAmJiBlcnJvci5jYXVzZT8uY29kZSA9PT0gJ0VDT05OUkVTRVQnKSB7XHJcbiAgICAgICAgICAgIGF3YWl0IGRlbGF5KDEwMDApO1xyXG4gICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyAtIDEpO1xyXG4gICAgICAgIH1cclxuICAgICAgICB0aHJvdyBlcnJvcjtcclxuICAgIH1cclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIFBhcnNpbmcgSGVscGVyc1xyXG4vLyA9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT1cclxuXHJcbmZ1bmN0aW9uIHBhcnNlR2FsbGVyeUxpc3QoZG9jKSB7XHJcbiAgICBjb25zdCBpdGVtcyA9IFtdO1xyXG4gICAgY29uc3Qgc2VlbklkcyA9IG5ldyBTZXQoKTtcclxuXHJcbiAgICBmb3IgKGNvbnN0IGdhbGxlcnkgb2YgZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJy5nYWxsZXJ5JykpIHtcclxuICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICBjb25zdCBsaW5rRWwgPSBnYWxsZXJ5LnF1ZXJ5U2VsZWN0b3IoJ2EuY292ZXJbaHJlZio9XCIvZy9cIl0nKTtcclxuICAgICAgICAgICAgaWYgKCFsaW5rRWwpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgaHJlZiA9IGxpbmtFbC5ocmVmIHx8IGxpbmtFbC5nZXRBdHRyaWJ1dGUoJ2hyZWYnKSB8fCAnJztcclxuICAgICAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9cXC9nXFwvKFxcZCspLyk7XHJcbiAgICAgICAgICAgIGlmICghbWF0Y2gpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgaWQgPSBtYXRjaFsxXTtcclxuICAgICAgICAgICAgaWYgKHNlZW5JZHMuaGFzKGlkKSkgY29udGludWU7XHJcbiAgICAgICAgICAgIHNlZW5JZHMuYWRkKGlkKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGltZ0VsID0gZ2FsbGVyeS5xdWVyeVNlbGVjdG9yKCdpbWcnKTtcclxuICAgICAgICAgICAgY29uc3QgY2FwdGlvbkVsID0gZ2FsbGVyeS5xdWVyeVNlbGVjdG9yKCcuY2FwdGlvbicpO1xyXG4gICAgICAgICAgICBjb25zdCB0aXRsZSA9IGNhcHRpb25FbD8udGV4dENvbnRlbnQ/LnRyaW0oKSB8fCBgR2FsbGVyeSAke2lkfWA7XHJcblxyXG4gICAgICAgICAgICBsZXQgY292ZXJVcmwgPSBpbWdFbD8uZ2V0QXR0cmlidXRlKCdkYXRhLXNyYycpIHx8IGltZ0VsPy5zcmMgfHwgJyc7XHJcbiAgICAgICAgICAgIGlmIChjb3ZlclVybC5zdGFydHNXaXRoKCcvLycpKSBjb3ZlclVybCA9ICdodHRwczonICsgY292ZXJVcmw7XHJcblxyXG4gICAgICAgICAgICBpZiAoY292ZXJVcmwpIHtcclxuICAgICAgICAgICAgICAgIGl0ZW1zLnB1c2goeyBpZCwgdGl0bGU6IHRpdGxlLnJlcGxhY2UoL1xccysvZywgJyAnKS50cmltKCksIGNvdmVyVXJsLCB1cmw6IGAke0JBU0VfVVJMfS9nLyR7aWR9L2AgfSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICB9IGNhdGNoIHsgfVxyXG4gICAgfVxyXG4gICAgcmV0dXJuIGl0ZW1zO1xyXG59XHJcblxyXG5mdW5jdGlvbiBoYXNOZXh0UGFnZShkb2MpIHtcclxuICAgIHJldHVybiAhIWRvYy5xdWVyeVNlbGVjdG9yKCcucGFnaW5hdGlvbiBhLm5leHQnKTtcclxufVxyXG5cclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbi8vIEV4cG9ydHNcclxuLy8gPT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuICAgIG5vcm1hbGl6ZVRhY2hpVVJMKHJhd0lkLCB0aXRsZSkge1xyXG4gICAgICAgIGNvbnN0IG1hdGNoID0gcmF3SWQubWF0Y2goLyhcXGR7NSw3fSkvKTtcclxuICAgICAgICByZXR1cm4gbWF0Y2ggPyBtYXRjaFsxXSA6IHJhd0lkO1xyXG4gICAgfSxcclxuXHJcbiAgICBnZXRUYWNoaXlvbWlTb3VyY2VOYW1lczogKCkgPT4gWyduaGVudGFpJywgJ05IZW50YWknLCAnbkhlbnRhaSddLFxyXG5cclxuICAgIGdldEltYWdlSGVhZGVyczogKCkgPT4gKHsgJ1JlZmVyZXInOiBCQVNFX1VSTCArICcvJyB9KSxcclxuXHJcbiAgICBnZXRGaWx0ZXJzOiAoKSA9PiBbXHJcbiAgICAgICAge1xyXG4gICAgICAgICAgICBpZDogJ3NvcnQnLCBsYWJlbDogJ1NvcnQgQnknLCB0eXBlOiAnc2VsZWN0JywgZGVmYXVsdDogJycsXHJcbiAgICAgICAgICAgIG9wdGlvbnM6IFtcclxuICAgICAgICAgICAgICAgIHsgdmFsdWU6ICcnLCBsYWJlbDogJ1JlY2VudCcgfSxcclxuICAgICAgICAgICAgICAgIHsgdmFsdWU6ICdwb3B1bGFyLXRvZGF5JywgbGFiZWw6ICdQb3B1bGFyIFRvZGF5JyB9LFxyXG4gICAgICAgICAgICAgICAgeyB2YWx1ZTogJ3BvcHVsYXItd2VlaycsIGxhYmVsOiAnUG9wdWxhciBUaGlzIFdlZWsnIH0sXHJcbiAgICAgICAgICAgICAgICB7IHZhbHVlOiAncG9wdWxhcicsIGxhYmVsOiAnUG9wdWxhciBBbGwgVGltZScgfSxcclxuICAgICAgICAgICAgXSxcclxuICAgICAgICB9LFxyXG4gICAgXSxcclxuXHJcbiAgICBhc3luYyBnZXRQb3B1bGFyTWFuZ2EocGFnZSwgZmlsdGVycyA9IHt9KSB7XHJcbiAgICAgICAgY29uc3Qgc29ydCA9IGZpbHRlcnMuc29ydCB8fCAncG9wdWxhcic7XHJcbiAgICAgICAgbGV0IHVybCA9IGAke0JBU0VfVVJMfS9zZWFyY2gvP3E9ZW5nbGlzaCZwYWdlPSR7cGFnZX1gO1xyXG4gICAgICAgIGlmIChzb3J0KSB1cmwgKz0gYCZzb3J0PSR7c29ydH1gO1xyXG5cclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKHVybCkpO1xyXG4gICAgICAgIHJldHVybiB7IG1hbmdhOiBwYXJzZUdhbGxlcnlMaXN0KGRvYyksIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MpIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldExhdGVzdE1hbmdhKHBhZ2UsIGZpbHRlcnMgPSB7fSkge1xyXG4gICAgICAgIGNvbnN0IHNvcnQgPSBmaWx0ZXJzLnNvcnQgfHwgJyc7XHJcbiAgICAgICAgbGV0IHVybCA9IGAke0JBU0VfVVJMfS9zZWFyY2gvP3E9ZW5nbGlzaCZwYWdlPSR7cGFnZX1gO1xyXG4gICAgICAgIGlmIChzb3J0KSB1cmwgKz0gYCZzb3J0PSR7c29ydH1gO1xyXG5cclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKHVybCkpO1xyXG4gICAgICAgIHJldHVybiB7IG1hbmdhOiBwYXJzZUdhbGxlcnlMaXN0KGRvYyksIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MpIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIHNlYXJjaE1hbmdhKHF1ZXJ5LCBwYWdlLCBmaWx0ZXJzID0ge30pIHtcclxuICAgICAgICBjb25zdCBzb3J0ID0gZmlsdGVycy5zb3J0IHx8ICcnO1xyXG4gICAgICAgIGxldCB1cmwgPSBgJHtCQVNFX1VSTH0vc2VhcmNoLz9xPSR7ZW5jb2RlVVJJQ29tcG9uZW50KHF1ZXJ5KX0mcGFnZT0ke3BhZ2V9YDtcclxuICAgICAgICBpZiAoc29ydCkgdXJsICs9IGAmc29ydD0ke3NvcnR9YDtcclxuXHJcbiAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGF3YWl0IGZldGNoUGFnZSh1cmwpKTtcclxuICAgICAgICByZXR1cm4geyBtYW5nYTogcGFyc2VHYWxsZXJ5TGlzdChkb2MpLCBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jKSB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBnZXRNYW5nYURldGFpbHMobWFuZ2FJZCkge1xyXG4gICAgICAgIGNvbnN0IHVybCA9IGAke0JBU0VfVVJMfS9nLyR7bWFuZ2FJZH0vYDtcclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKHVybCkpO1xyXG5cclxuICAgICAgICBjb25zdCB0aXRsZSA9IGRvYy5xdWVyeVNlbGVjdG9yKCdoMS50aXRsZSAucHJldHR5Jyk/LnRleHRDb250ZW50Py50cmltKCkgfHwgYEdhbGxlcnkgJHttYW5nYUlkfWA7XHJcbiAgICAgICAgbGV0IGNvdmVyVXJsID0gZG9jLnF1ZXJ5U2VsZWN0b3IoJyNjb3ZlciBpbWcnKT8uZ2V0QXR0cmlidXRlKCdkYXRhLXNyYycpIHx8IGRvYy5xdWVyeVNlbGVjdG9yKCcjY292ZXIgaW1nJyk/LnNyYyB8fCAnJztcclxuICAgICAgICBpZiAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLy8nKSkgY292ZXJVcmwgPSAnaHR0cHM6JyArIGNvdmVyVXJsO1xyXG5cclxuICAgICAgICBsZXQgYXJ0aXN0ID0gJycsIGdyb3VwID0gJycsIHBhcm9keSA9ICcnLCBsYW5ndWFnZSA9ICdlbmdsaXNoJywgcGFnZUNvdW50ID0gMCwgY2F0ZWdvcnkgPSAnJztcclxuICAgICAgICBjb25zdCBnZW5yZXMgPSBbXTtcclxuXHJcbiAgICAgICAgZm9yIChjb25zdCBjb250YWluZXIgb2YgZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJyN0YWdzIC50YWctY29udGFpbmVyJykpIHtcclxuICAgICAgICAgICAgY29uc3QgZmllbGRUZXh0ID0gY29udGFpbmVyLnRleHRDb250ZW50Py50b0xvd2VyQ2FzZSgpIHx8ICcnO1xyXG4gICAgICAgICAgICBjb25zdCB0YWdzID0gQXJyYXkuZnJvbShjb250YWluZXIucXVlcnlTZWxlY3RvckFsbCgnLnRhZyAubmFtZScpKS5tYXAoZWwgPT4gZWwudGV4dENvbnRlbnQ/LnRyaW0oKSkuZmlsdGVyKEJvb2xlYW4pO1xyXG5cclxuICAgICAgICAgICAgaWYgKGZpZWxkVGV4dC5pbmNsdWRlcygncGFyb2RpZXM6JykpIHBhcm9keSA9IHRhZ3Muam9pbignLCAnKTtcclxuICAgICAgICAgICAgZWxzZSBpZiAoZmllbGRUZXh0LmluY2x1ZGVzKCd0YWdzOicpKSBnZW5yZXMucHVzaCguLi50YWdzKTtcclxuICAgICAgICAgICAgZWxzZSBpZiAoZmllbGRUZXh0LmluY2x1ZGVzKCdhcnRpc3RzOicpKSBhcnRpc3QgPSB0YWdzLmpvaW4oJywgJyk7XHJcbiAgICAgICAgICAgIGVsc2UgaWYgKGZpZWxkVGV4dC5pbmNsdWRlcygnZ3JvdXBzOicpKSBncm91cCA9IHRhZ3Muam9pbignLCAnKTtcclxuICAgICAgICAgICAgZWxzZSBpZiAoZmllbGRUZXh0LmluY2x1ZGVzKCdsYW5ndWFnZXM6JykpIHsgY29uc3QgbGFuZyA9IHRhZ3MuZmluZCh0ID0+IHQgIT09ICd0cmFuc2xhdGVkJyk7IGlmIChsYW5nKSBsYW5ndWFnZSA9IGxhbmc7IH1cclxuICAgICAgICAgICAgZWxzZSBpZiAoZmllbGRUZXh0LmluY2x1ZGVzKCdjYXRlZ29yaWVzOicpKSBjYXRlZ29yeSA9IHRhZ3Muam9pbignLCAnKTtcclxuICAgICAgICAgICAgZWxzZSBpZiAoZmllbGRUZXh0LmluY2x1ZGVzKCdwYWdlczonKSkgeyBwYWdlQ291bnQgPSBwYXJzZUludChjb250YWluZXIucXVlcnlTZWxlY3RvcignLnRhZyAubmFtZScpPy50ZXh0Q29udGVudCB8fCAnMCcsIDEwKTsgfVxyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgaWQ6IG1hbmdhSWQsIHRpdGxlLCBjb3ZlclVybCxcclxuICAgICAgICAgICAgYXV0aG9yOiBhcnRpc3QgfHwgZ3JvdXAgfHwgJ1Vua25vd24nLFxyXG4gICAgICAgICAgICBhcnRpc3Q6IGFydGlzdCB8fCAnVW5rbm93bicsXHJcbiAgICAgICAgICAgIGRlc2NyaXB0aW9uOiBwYXJvZHkgPyBgUGFyb2R5OiAke3Bhcm9keX1gIDogJycsXHJcbiAgICAgICAgICAgIGRldGFpbHM6IFtcclxuICAgICAgICAgICAgICAgIHsgbGFiZWw6ICdQYWdlcycsIHZhbHVlOiBwYWdlQ291bnQgfSxcclxuICAgICAgICAgICAgICAgIHsgbGFiZWw6ICdMYW5ndWFnZScsIHZhbHVlOiBsYW5ndWFnZS5jaGFyQXQoMCkudG9VcHBlckNhc2UoKSArIGxhbmd1YWdlLnNsaWNlKDEpIH0sXHJcbiAgICAgICAgICAgICAgICB7IGxhYmVsOiAnQ2F0ZWdvcnknLCB2YWx1ZTogY2F0ZWdvcnkgfSxcclxuICAgICAgICAgICAgXSxcclxuICAgICAgICAgICAgc3RhdHVzOiAnY29tcGxldGVkJywgZ2VucmVzLCB1cmxcclxuICAgICAgICB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBnZXRDaGFwdGVyTGlzdChtYW5nYUlkKSB7XHJcbiAgICAgICAgcmV0dXJuIFt7IGlkOiBtYW5nYUlkLCB0aXRsZTogJ0Z1bGwgR2FsbGVyeScsIGNoYXB0ZXJOdW1iZXI6IDEsIHVybDogYCR7QkFTRV9VUkx9L2cvJHttYW5nYUlkfS8xL2AgfV07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldENoYXB0ZXJQYWdlcyhjaGFwdGVySWQpIHtcclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoYXdhaXQgZmV0Y2hQYWdlKGAke0JBU0VfVVJMfS9nLyR7Y2hhcHRlcklkfS9gKSk7XHJcbiAgICAgICAgY29uc3QgcGFnZXMgPSBbXTtcclxuXHJcbiAgICAgICAgZm9yIChjb25zdCB0aHVtYiBvZiBkb2MucXVlcnlTZWxlY3RvckFsbCgnLnRodW1iLWNvbnRhaW5lciAuZ2FsbGVyeXRodW1iIGltZy5sYXp5bG9hZCcpKSB7XHJcbiAgICAgICAgICAgIGxldCB0aHVtYlVybCA9IHRodW1iLmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCB0aHVtYi5zcmMgfHwgJyc7XHJcblxyXG4gICAgICAgICAgICBpZiAodGh1bWJVcmwuc3RhcnRzV2l0aCgnZGF0YTonKSkge1xyXG4gICAgICAgICAgICAgICAgY29uc3Qgbm9zY3JpcHQgPSB0aHVtYi5jbG9zZXN0KCcudGh1bWItY29udGFpbmVyJyk/LnF1ZXJ5U2VsZWN0b3IoJ25vc2NyaXB0Jyk7XHJcbiAgICAgICAgICAgICAgICBpZiAobm9zY3JpcHQpIHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBtYXRjaCA9IG5vc2NyaXB0LmlubmVySFRNTC5tYXRjaCgvc3JjPVwiKFteXCJdKylcIi8pO1xyXG4gICAgICAgICAgICAgICAgICAgIGlmIChtYXRjaCkgdGh1bWJVcmwgPSBtYXRjaFsxXTtcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICBpZiAodGh1bWJVcmwuc3RhcnRzV2l0aCgnLy8nKSkgdGh1bWJVcmwgPSAnaHR0cHM6JyArIHRodW1iVXJsO1xyXG4gICAgICAgICAgICBpZiAoIXRodW1iVXJsIHx8IHRodW1iVXJsLnN0YXJ0c1dpdGgoJ2RhdGE6JykpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgLy8gRml4IGRvdWJsZWQgZXh0ZW5zaW9ucyBhbmQgY29udmVydCB0aHVtYm5haWwgdG8gZnVsbCBpbWFnZVxyXG4gICAgICAgICAgICBsZXQgZnVsbFVybCA9IHRodW1iVXJsLnJlcGxhY2UoL1xcLihqcGd8cG5nfGdpZnx3ZWJwKVxcLlxcMSQvaSwgJy4kMScpO1xyXG4gICAgICAgICAgICBmdWxsVXJsID0gZnVsbFVybFxyXG4gICAgICAgICAgICAgICAgLnJlcGxhY2UoL1xcL1xcL3QoXFxkKylcXC5uaGVudGFpXFwubmV0LywgJy8vaSQxLm5oZW50YWkubmV0JylcclxuICAgICAgICAgICAgICAgIC5yZXBsYWNlKC8oXFxkKyl0XFwuKGpwZ3xwbmd8Z2lmfHdlYnApKD86XFwuKGpwZ3xwbmd8Z2lmfHdlYnApKSokL2ksICckMS4kMicpO1xyXG4gICAgICAgICAgICBwYWdlcy5wdXNoKGZ1bGxVcmwpO1xyXG4gICAgICAgIH1cclxuICAgICAgICByZXR1cm4gcGFnZXM7XHJcbiAgICB9LFxyXG59O1xyXG4iXSwKICAibWFwcGluZ3MiOiAiOzs7Ozs7QUFBQTtBQUFBLDJCQUFBQSxVQUFBQyxTQUFBO0FBZUEsYUFBU0MsT0FBTSxJQUFJO0FBQ2YsYUFBTyxJQUFJLFFBQVEsYUFBVyxXQUFXLFNBQVMsRUFBRSxDQUFDO0FBQUEsSUFDekQ7QUFRQSxhQUFTLGNBQWMsTUFBTTtBQUN6QixhQUFPLEtBQUssVUFBVSxLQUFLLEVBQ3RCLFFBQVEsb0JBQW9CLEVBQUUsRUFDOUIsUUFBUSxTQUFTLEdBQUc7QUFBQSxJQUM3QjtBQVFBLGFBQVNDLGNBQWEsTUFBTTtBQUN4QixZQUFNLGtCQUFrQixPQUFPLGNBQWMsY0FBYyxZQUFZO0FBQ3ZFLFVBQUksaUJBQWlCO0FBQ2pCLGVBQU8sZ0JBQWdCLElBQUk7QUFBQSxNQUMvQjtBQUVBLFlBQU0sU0FBUyxJQUFJLFVBQVU7QUFDN0IsYUFBTyxPQUFPLGdCQUFnQixNQUFNLFdBQVc7QUFBQSxJQUNuRDtBQVFBLGFBQVMsT0FBTyxLQUFLLFNBQVM7QUFDMUIsVUFBSSxDQUFDO0FBQUssZUFBTztBQUNqQixVQUFJLElBQUksV0FBVyxJQUFJO0FBQUcsZUFBTyxXQUFXO0FBQzVDLFVBQUksSUFBSSxXQUFXLEdBQUc7QUFBRyxlQUFPLFVBQVU7QUFDMUMsYUFBTztBQUFBLElBQ1g7QUFTQSxRQUFNLGtCQUFrQjtBQUFBLE1BQ3BCO0FBQUEsTUFDQTtBQUFBLE1BQ0E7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LFVBQVUsU0FBUyxRQUFRLEdBQUc7QUFBRSxvQkFBWSxTQUFTLFVBQVUsY0FBYyxZQUFZLEdBQUcsZUFBZSxLQUFLLEVBQUU7QUFBQSxNQUFHO0FBQUEsSUFDbEk7QUFFQSxXQUFPO0FBQUEsTUFDSCxJQUFJO0FBQUEsTUFBUztBQUFBLE1BQU87QUFBQSxNQUNwQixRQUFRLFVBQVUsU0FBUztBQUFBLE1BQzNCLFFBQVEsVUFBVTtBQUFBLE1BQ2xCLGFBQWEsU0FBUyxXQUFXLE1BQU0sS0FBSztBQUFBLE1BQzVDLFNBQVM7QUFBQSxRQUNMLEVBQUUsT0FBTyxTQUFTLE9BQU8sVUFBVTtBQUFBLFFBQ25DLEVBQUUsT0FBTyxZQUFZLE9BQU8sU0FBUyxPQUFPLENBQUMsRUFBRSxZQUFZLElBQUksU0FBUyxNQUFNLENBQUMsRUFBRTtBQUFBLFFBQ2pGLEVBQUUsT0FBTyxZQUFZLE9BQU8sU0FBUztBQUFBLE1BQ3pDO0FBQUEsTUFDQSxRQUFRO0FBQUEsTUFBYTtBQUFBLE1BQVE7QUFBQSxJQUNqQztBQUFBLEVBQ0o7QUFBQSxFQUVBLE1BQU0sZUFBZSxTQUFTO0FBQzFCLFdBQU8sQ0FBQyxFQUFFLElBQUksU0FBUyxPQUFPLGdCQUFnQixlQUFlLEdBQUcsS0FBSyxHQUFHLFFBQVEsTUFBTSxPQUFPLE1BQU0sQ0FBQztBQUFBLEVBQ3hHO0FBQUEsRUFFQSxNQUFNLGdCQUFnQixXQUFXO0FBQzdCLFVBQU0sTUFBTSxhQUFhLE1BQU0sVUFBVSxHQUFHLFFBQVEsTUFBTSxTQUFTLEdBQUcsQ0FBQztBQUN2RSxVQUFNLFFBQVEsQ0FBQztBQUVmLGVBQVcsU0FBUyxJQUFJLGlCQUFpQiw2Q0FBNkMsR0FBRztBQUNyRixVQUFJLFdBQVcsTUFBTSxhQUFhLFVBQVUsS0FBSyxNQUFNLE9BQU87QUFFOUQsVUFBSSxTQUFTLFdBQVcsT0FBTyxHQUFHO0FBQzlCLGNBQU0sV0FBVyxNQUFNLFFBQVEsa0JBQWtCLEdBQUcsY0FBYyxVQUFVO0FBQzVFLFlBQUksVUFBVTtBQUNWLGdCQUFNLFFBQVEsU0FBUyxVQUFVLE1BQU0sZUFBZTtBQUN0RCxjQUFJO0FBQU8sdUJBQVcsTUFBTSxDQUFDO0FBQUEsUUFDakM7QUFBQSxNQUNKO0FBQ0EsVUFBSSxTQUFTLFdBQVcsSUFBSTtBQUFHLG1CQUFXLFdBQVc7QUFDckQsVUFBSSxDQUFDLFlBQVksU0FBUyxXQUFXLE9BQU87QUFBRztBQUcvQyxVQUFJLFVBQVUsU0FBUyxRQUFRLDhCQUE4QixLQUFLO0FBQ2xFLGdCQUFVLFFBQ0wsUUFBUSw0QkFBNEIsbUJBQW1CLEVBQ3ZELFFBQVEseURBQXlELE9BQU87QUFDN0UsWUFBTSxLQUFLLE9BQU87QUFBQSxJQUN0QjtBQUNBLFdBQU87QUFBQSxFQUNYO0FBQ0o7IiwKICAibmFtZXMiOiBbImV4cG9ydHMiLCAibW9kdWxlIiwgImRlbGF5IiwgInBhcnNlSFRNTERvYyIsICJjcmVhdGVSYXRlTGltaXRlciJdCn0K
