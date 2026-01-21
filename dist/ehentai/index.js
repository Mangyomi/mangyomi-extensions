// sources/ehentai/source.js
var BASE_URL = "https://e-hentai.org";
var delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var lastRequestTime = 0;
var MIN_REQUEST_INTERVAL = 100;
var paginationCursors = {
  latest: null,
  // Next cursor for getLatestManga
  popular: null,
  // Next cursor for getPopularManga  
  search: {}
  // Next cursor per search query
};
async function fetchPage(url, retries = 2, useBrowser = false, fast = true) {
  const now = Date.now();
  const timeSinceLast = now - lastRequestTime;
  if (timeSinceLast < MIN_REQUEST_INTERVAL) {
    await delay(MIN_REQUEST_INTERVAL - timeSinceLast);
  }
  lastRequestTime = Date.now();
  if (useBrowser && typeof browserFetch === "function") {
    console.log("[E-Hentai] Using browserFetch for:", url, fast ? "(fast mode)" : "");
    const response = await browserFetch(url, { fast: true });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: browserFetch failed`);
    }
    const text = await response.text();
    if (text.includes("Content Warning") && text.includes("View Gallery") && !url.includes("nw=")) {
      console.log("[E-Hentai] Content warning detected, adding nw=always to bypass");
      const separator = url.includes("?") ? "&" : "?";
      const bypassUrl = url + separator + "nw=always";
      await delay(200);
      return fetchPage(bypassUrl, retries, useBrowser, fast);
    }
    if (text.includes("Content Warning") && text.includes("View Gallery")) {
      console.warn("[E-Hentai] Content warning bypass failed - this gallery requires manual acknowledgment");
      throw new Error("Content warning page requires manual acknowledgment");
    }
    return text;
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
        console.warn(`[E-Hentai] Rate limited on ${url}, waiting 3s...`);
        await delay(3e3 + Math.random() * 1e3);
        return fetchPage(url, retries - 1, useBrowser, fast);
      }
      throw new Error("HTTP 429: Too Many Requests");
    }
    if (response.status === 403 || response.status === 503) {
      if (typeof browserFetch === "function") {
        console.log("[E-Hentai] Blocked, trying browserFetch...");
        return fetchPage(url, retries, true, fast);
      }
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    const text = await response.text();
    if (text.includes("Content Warning") && text.includes("View Gallery") && !url.includes("nw=")) {
      console.log("[E-Hentai] Content warning detected, adding nw=always to bypass");
      const separator = url.includes("?") ? "&" : "?";
      const bypassUrl = url + separator + "nw=always";
      await delay(200);
      return fetchPage(bypassUrl, retries, useBrowser, fast);
    }
    if (text.includes("Content Warning") && text.includes("View Gallery")) {
      console.warn("[E-Hentai] Content warning bypass failed");
      throw new Error("Content warning page requires manual acknowledgment");
    }
    return text;
  } catch (error) {
    if (retries > 0 && typeof browserFetch === "function") {
      console.log("[E-Hentai] Connection error, trying browserFetch:", error.message);
      return fetchPage(url, retries - 1, true, fast);
    }
    throw error;
  }
}
function parseHTMLDoc(html) {
  const globalParseHTML = typeof parseHTML !== "undefined" ? parseHTML : null;
  if (globalParseHTML) {
    return globalParseHTML(html);
  }
  const parser = new DOMParser();
  return parser.parseFromString(html, "text/html");
}
function extractGalleryId(url) {
  const match = url.match(/\/g\/(\d+)\/([a-f0-9]+)/);
  if (match) {
    return `${match[1]}/${match[2]}`;
  }
  const numMatch = url.match(/\/g\/(\d+)/);
  return numMatch ? numMatch[1] : null;
}
function parseGalleryList(doc) {
  const items = [];
  const seenIds = /* @__PURE__ */ new Set();
  const galleryRows = doc.querySelectorAll("table.itg tr");
  for (const row of galleryRows) {
    try {
      const linkEl = row.querySelector("td.gl3c a") || row.querySelector("td.glname a") || row.querySelector('a[href*="/g/"]');
      if (!linkEl)
        continue;
      const href = linkEl.href || linkEl.getAttribute("href") || "";
      const id = extractGalleryId(href);
      if (!id || seenIds.has(id))
        continue;
      seenIds.add(id);
      const title = linkEl.textContent?.trim() || `Gallery ${id}`;
      const imgEl = row.querySelector("img");
      let coverUrl = imgEl?.getAttribute("data-src") || imgEl?.src || "";
      if (coverUrl.startsWith("//")) {
        coverUrl = "https:" + coverUrl;
      }
      if (!coverUrl) {
        const thumbDiv = row.querySelector(".gl1c div, .glthumb div");
        if (thumbDiv) {
          const style = thumbDiv.getAttribute("style") || "";
          const bgMatch = style.match(/url\(([^)]+)\)/);
          if (bgMatch) {
            coverUrl = bgMatch[1].replace(/['"]/g, "");
          }
        }
      }
      items.push({
        id,
        title: title.replace(/\s+/g, " ").trim(),
        coverUrl,
        url: href.startsWith("http") ? href : BASE_URL + href
      });
    } catch (e) {
      console.error("[E-Hentai] Error parsing gallery item:", e);
    }
  }
  return items;
}
function hasNextPage(doc) {
  const nextLink = doc.querySelector("a#unext");
  if (nextLink) {
    const href = nextLink.getAttribute("href");
    return !!href && href !== "";
  }
  return false;
}
function getNextCursor(doc) {
  const nextLink = doc.querySelector("a#unext");
  if (nextLink) {
    const href = nextLink.getAttribute("href");
    if (href) {
      const match = href.match(/[?&]next=(\d+)/);
      if (match) {
        return match[1];
      }
    }
  }
  return null;
}
async function getChapterPagesLegacy(chapterId) {
  const baseGalleryUrl = `${BASE_URL}/g/${chapterId}/`;
  const allViewerUrls = [];
  let galleryPageUrl = baseGalleryUrl;
  let pageNum = 0;
  console.log(`[E-Hentai] Collecting viewer URLs from gallery...`);
  while (galleryPageUrl) {
    try {
      const response = await serverFetch(galleryPageUrl);
      if (!response.ok) {
        console.error(`[E-Hentai] Gallery fetch failed: ${response.status}`);
        break;
      }
      const galleryHtml = await response.text();
      const galleryDoc = parseHTMLDoc(galleryHtml);
      const viewerLinks = galleryDoc.querySelectorAll('div#gdt a[href*="/s/"]');
      for (const link of viewerLinks) {
        let href = link.getAttribute("href");
        if (href && !allViewerUrls.includes(href)) {
          allViewerUrls.push(href.startsWith("http") ? href : BASE_URL + href);
        }
      }
      console.log(`[E-Hentai] Gallery page ${pageNum}: ${viewerLinks.length} URLs (total: ${allViewerUrls.length})`);
      const paginationLinks = galleryDoc.querySelectorAll("table.ptt td a");
      let hasNext = false;
      for (const link of paginationLinks) {
        if (link.textContent?.trim() === ">") {
          const nextHref = link.getAttribute("href");
          if (nextHref && nextHref !== galleryPageUrl) {
            galleryPageUrl = nextHref.startsWith("http") ? nextHref : BASE_URL + nextHref;
            hasNext = true;
            break;
          }
        }
      }
      if (!hasNext)
        galleryPageUrl = null;
      pageNum++;
    } catch (e) {
      console.error(`[E-Hentai] Gallery fetch error:`, e.message);
      break;
    }
  }
  console.log(`[E-Hentai] Collected ${allViewerUrls.length} viewer URLs (lazy resolution)`);
  return allViewerUrls;
}
module.exports = {
  normalizeTachiURL(rawId, title) {
    const match = rawId.match(/(\d+)(?:\/([a-f0-9]+))?/);
    if (match) {
      return match[2] ? `${match[1]}/${match[2]}` : match[1];
    }
    return rawId;
  },
  getTachiyomiSourceNames() {
    return [
      "E-Hentai",
      "EHentai",
      "e-hentai",
      "ehentai"
    ];
  },
  getImageHeaders() {
    return {
      "Referer": BASE_URL + "/"
    };
  },
  getFilters() {
    return [
      {
        id: "category",
        label: "Category",
        type: "select",
        options: [
          { value: "", label: "All" },
          { value: "doujinshi", label: "Doujinshi" },
          { value: "manga", label: "Manga" },
          { value: "artistcg", label: "Artist CG" },
          { value: "gamecg", label: "Game CG" },
          { value: "western", label: "Western" },
          { value: "non-h", label: "Non-H" },
          { value: "imageset", label: "Image Set" },
          { value: "cosplay", label: "Cosplay" },
          { value: "asianporn", label: "Asian Porn" },
          { value: "misc", label: "Misc" }
        ],
        default: ""
      },
      {
        id: "minRating",
        label: "Minimum Rating",
        type: "select",
        options: [
          { value: "", label: "Any" },
          { value: "2", label: "2+ Stars" },
          { value: "3", label: "3+ Stars" },
          { value: "4", label: "4+ Stars" },
          { value: "5", label: "5 Stars" }
        ],
        default: ""
      }
    ];
  },
  async getPopularManga(page, filters = {}) {
    try {
      let url = `${BASE_URL}/?f_search=english`;
      if (page === 1) {
        paginationCursors.popular = null;
      } else if (paginationCursors.popular) {
        url += `&next=${paginationCursors.popular}`;
      }
      if (filters.category) {
        url += `&f_cats=${filters.category}`;
      }
      if (filters.minRating) {
        url += `&f_srdd=${filters.minRating}`;
      }
      console.log(`[E-Hentai] getPopularManga page=${page}, cursor=${paginationCursors.popular}, URL=${url}`);
      const html = await fetchPage(url);
      const doc = parseHTMLDoc(html);
      paginationCursors.popular = getNextCursor(doc);
      return {
        manga: parseGalleryList(doc),
        hasNextPage: hasNextPage(doc)
      };
    } catch (e) {
      console.error("[E-Hentai] getPopularManga failed:", e);
      throw e;
    }
  },
  async getLatestManga(page, filters = {}) {
    try {
      let url = `${BASE_URL}/`;
      if (page === 1) {
        paginationCursors.latest = null;
      } else if (paginationCursors.latest) {
        url += `?next=${paginationCursors.latest}`;
      }
      const hasQuery = url.includes("?");
      if (filters.category) {
        url += (hasQuery ? "&" : "?") + `f_cats=${filters.category}`;
      }
      if (filters.minRating) {
        url += (url.includes("?") ? "&" : "?") + `f_srdd=${filters.minRating}`;
      }
      console.log(`[E-Hentai] getLatestManga page=${page}, cursor=${paginationCursors.latest}, URL=${url}`);
      const html = await fetchPage(url);
      const doc = parseHTMLDoc(html);
      paginationCursors.latest = getNextCursor(doc);
      return {
        manga: parseGalleryList(doc),
        hasNextPage: hasNextPage(doc)
      };
    } catch (e) {
      console.error("[E-Hentai] getLatestManga failed:", e);
      throw e;
    }
  },
  async searchManga(query, page, filters = {}) {
    try {
      const searchQuery = encodeURIComponent(query);
      let url = `${BASE_URL}/?f_search=${searchQuery}`;
      const queryKey = query.toLowerCase().trim();
      if (page === 1) {
        paginationCursors.search[queryKey] = null;
      } else if (paginationCursors.search[queryKey]) {
        url += `&next=${paginationCursors.search[queryKey]}`;
      }
      if (filters.category) {
        url += `&f_cats=${filters.category}`;
      }
      if (filters.minRating) {
        url += `&f_srdd=${filters.minRating}`;
      }
      console.log(`[E-Hentai] searchManga page=${page}, query="${query}", URL=${url}`);
      const html = await fetchPage(url);
      const doc = parseHTMLDoc(html);
      paginationCursors.search[queryKey] = getNextCursor(doc);
      return {
        manga: parseGalleryList(doc),
        hasNextPage: hasNextPage(doc)
      };
    } catch (e) {
      console.error("[E-Hentai] searchManga failed:", e);
      throw e;
    }
  },
  async getMangaDetails(mangaId) {
    try {
      const url = `${BASE_URL}/g/${mangaId}/`;
      const html = await fetchPage(url);
      const doc = parseHTMLDoc(html);
      const titleJp = doc.querySelector("#gn")?.textContent?.trim();
      const titleEn = doc.querySelector("#gj")?.textContent?.trim();
      const title = titleEn || titleJp || `Gallery ${mangaId}`;
      const coverImg = doc.querySelector("#gd1 img, #gd1 div");
      let coverUrl = "";
      if (coverImg) {
        if (coverImg.tagName === "IMG") {
          coverUrl = coverImg.src || coverImg.getAttribute("data-src") || "";
        } else {
          const style = coverImg.getAttribute("style") || "";
          const match = style.match(/url\(([^)]+)\)/);
          if (match) {
            coverUrl = match[1].replace(/['"]/g, "");
          }
        }
      }
      let uploader = "";
      let posted = "";
      let pages = 0;
      let category = "";
      const gddRows = doc.querySelectorAll("#gdd tr");
      for (const row of gddRows) {
        const label = row.querySelector(".gdt1")?.textContent?.toLowerCase() || "";
        const value = row.querySelector(".gdt2")?.textContent?.trim() || "";
        if (label.includes("posted")) {
          posted = value;
        } else if (label.includes("uploader")) {
          uploader = value;
        } else if (label.includes("length")) {
          const match = value.match(/(\d+)/);
          if (match)
            pages = parseInt(match[1]);
        } else if (label.includes("category")) {
          category = value;
        }
      }
      const genres = [];
      let artist = "";
      let parody = "";
      let language = "english";
      const tagRows = doc.querySelectorAll("#taglist tr");
      for (const row of tagRows) {
        const typeEl = row.querySelector("td.tc");
        const tagType = typeEl?.textContent?.replace(":", "").trim().toLowerCase() || "";
        const tagLinks = row.querySelectorAll("td a");
        const tags = Array.from(tagLinks).map((a) => a.textContent?.trim()).filter(Boolean);
        if (tagType === "artist") {
          artist = tags.join(", ");
        } else if (tagType === "parody") {
          parody = tags.join(", ");
        } else if (tagType === "language") {
          const lang = tags.find((t) => t !== "translated");
          if (lang)
            language = lang;
        } else if (["female", "male", "mixed", "other"].includes(tagType)) {
          genres.push(...tags);
        }
      }
      let description = "";
      if (parody)
        description += `Parody: ${parody}
`;
      if (uploader)
        description += `Uploader: ${uploader}
`;
      if (posted)
        description += `Posted: ${posted}`;
      return {
        id: mangaId,
        title,
        coverUrl,
        author: artist || uploader || "Unknown",
        artist: artist || "Unknown",
        description: description.trim(),
        details: [
          { label: "Pages", value: pages },
          { label: "Category", value: category },
          { label: "Language", value: language.charAt(0).toUpperCase() + language.slice(1) }
        ],
        status: "completed",
        genres,
        url
      };
    } catch (e) {
      console.error("[E-Hentai] getMangaDetails failed:", e);
      throw e;
    }
  },
  async getChapterList(mangaId) {
    return [{
      id: mangaId,
      title: "Full Gallery",
      chapterNumber: 1,
      url: `${BASE_URL}/g/${mangaId}/`
    }];
  },
  async getChapterPages(chapterId) {
    try {
      console.log(`[E-Hentai] Fetching chapter pages for: ${chapterId}`);
      return await getChapterPagesLegacy(chapterId);
    } catch (e) {
      console.error("[E-Hentai] getChapterPages failed:", e);
      throw e;
    }
  },
  /**
   * Streaming version of getChapterPages
   * Phase 1: Collect viewer URLs from gallery thumbnails (fast)
   * Phase 2: Fetch image URLs using serverFetch in parallel (no browser needed!)
   */
  async getChapterPagesStreaming(chapterId) {
    try {
      console.log(`[E-Hentai] [Streaming] Fetching chapter pages for: ${chapterId}`);
      const baseGalleryUrl = `${BASE_URL}/g/${chapterId}/`;
      const allViewerUrls = [];
      console.log(`[E-Hentai] [Streaming] Phase 1: Fetching first page to get total...`);
      const extractViewerUrls = (galleryHtml) => {
        const doc = parseHTMLDoc(galleryHtml);
        const urls = [];
        const viewerLinks = doc.querySelectorAll('div#gdt a[href*="/s/"]');
        for (const link of viewerLinks) {
          let href = link.getAttribute("href");
          if (href) {
            urls.push(href.startsWith("http") ? href : BASE_URL + href);
          }
        }
        return { urls, doc };
      };
      const getTotalPages = (doc) => {
        const paginationLinks = doc.querySelectorAll("table.ptt td a");
        let maxPage = 0;
        for (const link of paginationLinks) {
          const text = link.textContent?.trim();
          const pageNum = parseInt(text);
          if (!isNaN(pageNum) && pageNum > maxPage) {
            maxPage = pageNum;
          }
        }
        return maxPage || 1;
      };
      const firstResponse = await serverFetch(baseGalleryUrl);
      if (!firstResponse.ok) {
        console.error(`[E-Hentai] First gallery fetch failed: ${firstResponse.status}`);
        sendStreamingPages([], true, 0);
        return;
      }
      const firstHtml = await firstResponse.text();
      const { urls: firstUrls, doc: firstDoc } = extractViewerUrls(firstHtml);
      allViewerUrls.push(...firstUrls);
      const totalPages = getTotalPages(firstDoc);
      console.log(`[E-Hentai] [Streaming] Found ${totalPages} gallery pages, fetching in parallel...`);
      if (typeof isStreamingCancelled === "function" && isStreamingCancelled()) {
        console.log("[E-Hentai] [Streaming] Cancelled");
        sendStreamingPages([], true, 0);
        return;
      }
      if (totalPages > 1) {
        const pageNumbers = [];
        for (let i = 1; i < totalPages; i++) {
          pageNumbers.push(i);
        }
        const BATCH_SIZE = 5;
        const DELAY_MS = 500;
        for (let i = 0; i < pageNumbers.length; i += BATCH_SIZE) {
          if (typeof isStreamingCancelled === "function" && isStreamingCancelled()) {
            console.log("[E-Hentai] [Streaming] Cancelled");
            sendStreamingPages(allViewerUrls, true, allViewerUrls.length);
            return;
          }
          const batch = pageNumbers.slice(i, i + BATCH_SIZE);
          const batchResults = await Promise.all(batch.map(async (pageNum) => {
            try {
              const url = `${baseGalleryUrl}?p=${pageNum}`;
              const response = await serverFetch(url);
              if (!response.ok)
                return [];
              const html = await response.text();
              return extractViewerUrls(html).urls;
            } catch (e) {
              console.error(`[E-Hentai] Gallery page ${pageNum} error:`, e.message);
              return [];
            }
          }));
          for (const urls of batchResults) {
            allViewerUrls.push(...urls);
          }
          console.log(`[E-Hentai] [Streaming] Fetched pages ${batch[0]}-${batch[batch.length - 1]} (total: ${allViewerUrls.length} URLs)`);
          sendStreamingPages(allViewerUrls, false, null);
          if (i + BATCH_SIZE < pageNumbers.length) {
            await new Promise((r) => setTimeout(r, DELAY_MS));
          }
        }
      }
      console.log(`[E-Hentai] [Streaming] Phase 1 complete: ${allViewerUrls.length} viewer URLs`);
      if (allViewerUrls.length === 0) {
        sendStreamingPages([], true, 0);
        return;
      }
      sendStreamingPages(allViewerUrls, true, allViewerUrls.length);
      console.log(`[E-Hentai] [Streaming] Complete: ${allViewerUrls.length} viewer URLs (lazy resolution)`);
    } catch (e) {
      console.error("[E-Hentai] [Streaming] Error:", e);
      sendStreamingPages([], true, null);
    }
  },
  /**
   * Lazy image URL resolution - like Tachiyomi's imageUrlParse
   * Called when a page needs to be displayed
   * @param pageUrl - The viewer page URL (from getChapterPages)
   * @returns The actual image URL
   */
  async getImageUrl(pageUrl) {
    try {
      console.log(`[E-Hentai] getImageUrl: ${pageUrl}`);
      if (pageUrl.includes("/h/") || pageUrl.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
        return pageUrl;
      }
      const response = await serverFetch(pageUrl);
      if (!response.ok) {
        throw new Error(`Failed to load viewer page: ${response.status}`);
      }
      const html = await response.text();
      const doc = parseHTMLDoc(html);
      const imgEl = doc.querySelector("img#img");
      const imgSrc = imgEl?.getAttribute("src");
      if (!imgSrc) {
        throw new Error("Image element not found");
      }
      console.log(`[E-Hentai] Resolved: ${imgSrc}`);
      return imgSrc;
    } catch (e) {
      console.error("[E-Hentai] getImageUrl failed:", e);
      throw e;
    }
  }
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vc291cmNlcy9laGVudGFpL3NvdXJjZS5qcyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiLyoqXHJcbiAqIEUtSGVudGFpIEV4dGVuc2lvbiBmb3IgTWFuZ3lvbWlcclxuICogQmFzZWQgb24gc2NyYXBpbmcgbG9naWMgZnJvbSBBZ2VudGljIEV4dHJhY3RvclxyXG4gKiBVc2VzIEUtSGVudGFpIEpTT04gQVBJIGZvciBmYXN0ZXIgZGF0YSBmZXRjaGluZ1xyXG4gKi9cclxuXHJcbmNvbnN0IEJBU0VfVVJMID0gJ2h0dHBzOi8vZS1oZW50YWkub3JnJztcclxuY29uc3QgQVBJX1VSTCA9ICdodHRwczovL2FwaS5lLWhlbnRhaS5vcmcvYXBpLnBocCc7XHJcblxyXG5jb25zdCBkZWxheSA9IChtcykgPT4gbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIG1zKSk7XHJcblxyXG5sZXQgbGFzdFJlcXVlc3RUaW1lID0gMDtcclxuY29uc3QgTUlOX1JFUVVFU1RfSU5URVJWQUwgPSAxMDA7IC8vIFJlZHVjZWQgZm9yIGZhc3RlciBicm93c2luZ1xyXG5cclxuLy8gQ3Vyc29yLWJhc2VkIHBhZ2luYXRpb24gZm9yIEUtSGVudGFpICh0aGV5IHVzZSA/bmV4dD10aW1lc3RhbXAgaW5zdGVhZCBvZiBwYWdlIG51bWJlcnMpXHJcbmNvbnN0IHBhZ2luYXRpb25DdXJzb3JzID0ge1xyXG4gICAgbGF0ZXN0OiBudWxsLCAgICAgLy8gTmV4dCBjdXJzb3IgZm9yIGdldExhdGVzdE1hbmdhXHJcbiAgICBwb3B1bGFyOiBudWxsLCAgICAvLyBOZXh0IGN1cnNvciBmb3IgZ2V0UG9wdWxhck1hbmdhICBcclxuICAgIHNlYXJjaDoge30gICAgICAgIC8vIE5leHQgY3Vyc29yIHBlciBzZWFyY2ggcXVlcnlcclxufTtcclxuXHJcbi8qKlxyXG4gKiBDYWxsIEUtSGVudGFpIEpTT04gQVBJXHJcbiAqL1xyXG5hc3luYyBmdW5jdGlvbiBmZXRjaEFwaShtZXRob2QsIHBhcmFtcykge1xyXG4gICAgdHJ5IHtcclxuICAgICAgICBjb25zdCBib2R5ID0ge1xyXG4gICAgICAgICAgICBtZXRob2QsXHJcbiAgICAgICAgICAgIC4uLnBhcmFtc1xyXG4gICAgICAgIH07XHJcblxyXG4gICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgZmV0Y2goQVBJX1VSTCwge1xyXG4gICAgICAgICAgICBtZXRob2Q6ICdQT1NUJyxcclxuICAgICAgICAgICAgaGVhZGVyczoge1xyXG4gICAgICAgICAgICAgICAgJ0NvbnRlbnQtVHlwZSc6ICdhcHBsaWNhdGlvbi9qc29uJyxcclxuICAgICAgICAgICAgICAgICdVc2VyLUFnZW50JzogJ01vemlsbGEvNS4wIChXaW5kb3dzIE5UIDEwLjA7IFdpbjY0OyB4NjQpIEFwcGxlV2ViS2l0LzUzNy4zNicsXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgICAgIGJvZHk6IEpTT04uc3RyaW5naWZ5KGJvZHkpLFxyXG4gICAgICAgIH0pO1xyXG5cclxuICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XHJcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgQVBJIEhUVFAgJHtyZXNwb25zZS5zdGF0dXN9YCk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICByZXR1cm4gcmVzcG9uc2UuanNvbigpO1xyXG4gICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgIGNvbnNvbGUuZXJyb3IoJ1tFLUhlbnRhaV0gQVBJIGNhbGwgZmFpbGVkOicsIGUpO1xyXG4gICAgICAgIHRocm93IGU7XHJcbiAgICB9XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBGZXRjaCBwYWdlIHdpdGggcmF0ZSBsaW1pdGluZyBhbmQgZXJyb3IgaGFuZGxpbmdcclxuICovXHJcbmFzeW5jIGZ1bmN0aW9uIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgPSAyLCB1c2VCcm93c2VyID0gZmFsc2UsIGZhc3QgPSB0cnVlKSB7XHJcbiAgICBjb25zdCBub3cgPSBEYXRlLm5vdygpO1xyXG4gICAgY29uc3QgdGltZVNpbmNlTGFzdCA9IG5vdyAtIGxhc3RSZXF1ZXN0VGltZTtcclxuICAgIGlmICh0aW1lU2luY2VMYXN0IDwgTUlOX1JFUVVFU1RfSU5URVJWQUwpIHtcclxuICAgICAgICBhd2FpdCBkZWxheShNSU5fUkVRVUVTVF9JTlRFUlZBTCAtIHRpbWVTaW5jZUxhc3QpO1xyXG4gICAgfVxyXG4gICAgbGFzdFJlcXVlc3RUaW1lID0gRGF0ZS5ub3coKTtcclxuXHJcbiAgICBpZiAodXNlQnJvd3NlciAmJiB0eXBlb2YgYnJvd3NlckZldGNoID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgY29uc29sZS5sb2coJ1tFLUhlbnRhaV0gVXNpbmcgYnJvd3NlckZldGNoIGZvcjonLCB1cmwsIGZhc3QgPyAnKGZhc3QgbW9kZSknIDogJycpO1xyXG4gICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgYnJvd3NlckZldGNoKHVybCwgeyBmYXN0OiB0cnVlIH0pO1xyXG4gICAgICAgIGlmICghcmVzcG9uc2Uub2spIHtcclxuICAgICAgICAgICAgdGhyb3cgbmV3IEVycm9yKGBIVFRQICR7cmVzcG9uc2Uuc3RhdHVzfTogYnJvd3NlckZldGNoIGZhaWxlZGApO1xyXG4gICAgICAgIH1cclxuICAgICAgICBjb25zdCB0ZXh0ID0gYXdhaXQgcmVzcG9uc2UudGV4dCgpO1xyXG5cclxuICAgICAgICAvLyBEZXRlY3QgY29udGVudCB3YXJuaW5nIHBhZ2UgYW5kIGJ5cGFzcyBpdCAob25seSB0cnkgb25jZSlcclxuICAgICAgICBpZiAodGV4dC5pbmNsdWRlcygnQ29udGVudCBXYXJuaW5nJykgJiYgdGV4dC5pbmNsdWRlcygnVmlldyBHYWxsZXJ5JykgJiYgIXVybC5pbmNsdWRlcygnbnc9JykpIHtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coJ1tFLUhlbnRhaV0gQ29udGVudCB3YXJuaW5nIGRldGVjdGVkLCBhZGRpbmcgbnc9YWx3YXlzIHRvIGJ5cGFzcycpO1xyXG4gICAgICAgICAgICBjb25zdCBzZXBhcmF0b3IgPSB1cmwuaW5jbHVkZXMoJz8nKSA/ICcmJyA6ICc/JztcclxuICAgICAgICAgICAgY29uc3QgYnlwYXNzVXJsID0gdXJsICsgc2VwYXJhdG9yICsgJ253PWFsd2F5cyc7XHJcbiAgICAgICAgICAgIGF3YWl0IGRlbGF5KDIwMCk7XHJcbiAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UoYnlwYXNzVXJsLCByZXRyaWVzLCB1c2VCcm93c2VyLCBmYXN0KTtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIC8vIElmIHN0aWxsIHNob3dpbmcgd2FybmluZyBhZnRlciBieXBhc3MgYXR0ZW1wdCwgc2tpcCB0aGlzIGdhbGxlcnlcclxuICAgICAgICBpZiAodGV4dC5pbmNsdWRlcygnQ29udGVudCBXYXJuaW5nJykgJiYgdGV4dC5pbmNsdWRlcygnVmlldyBHYWxsZXJ5JykpIHtcclxuICAgICAgICAgICAgY29uc29sZS53YXJuKCdbRS1IZW50YWldIENvbnRlbnQgd2FybmluZyBieXBhc3MgZmFpbGVkIC0gdGhpcyBnYWxsZXJ5IHJlcXVpcmVzIG1hbnVhbCBhY2tub3dsZWRnbWVudCcpO1xyXG4gICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0NvbnRlbnQgd2FybmluZyBwYWdlIHJlcXVpcmVzIG1hbnVhbCBhY2tub3dsZWRnbWVudCcpO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIHRleHQ7XHJcbiAgICB9XHJcblxyXG4gICAgdHJ5IHtcclxuICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGZldGNoKHVybCwge1xyXG4gICAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgICAgICAnVXNlci1BZ2VudCc6ICdNb3ppbGxhLzUuMCAoV2luZG93cyBOVCAxMC4wOyBXaW42NDsgeDY0KSBBcHBsZVdlYktpdC81MzcuMzYgKEtIVE1MLCBsaWtlIEdlY2tvKSBDaHJvbWUvMTIwLjAuMC4wIFNhZmFyaS81MzcuMzYnLFxyXG4gICAgICAgICAgICAgICAgJ0FjY2VwdCc6ICd0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLGFwcGxpY2F0aW9uL3htbDtxPTAuOSxpbWFnZS93ZWJwLCovKjtxPTAuOCcsXHJcbiAgICAgICAgICAgICAgICAnQWNjZXB0LUxhbmd1YWdlJzogJ2VuLVVTLGVuO3E9MC41JyxcclxuICAgICAgICAgICAgICAgICdSZWZlcmVyJzogQkFTRV9VUkwgKyAnLycsXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgfSk7XHJcblxyXG4gICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDQyOSkge1xyXG4gICAgICAgICAgICBpZiAocmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgIGNvbnNvbGUud2FybihgW0UtSGVudGFpXSBSYXRlIGxpbWl0ZWQgb24gJHt1cmx9LCB3YWl0aW5nIDNzLi4uYCk7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSgzMDAwICsgTWF0aC5yYW5kb20oKSAqIDEwMDApO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMgLSAxLCB1c2VCcm93c2VyLCBmYXN0KTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0hUVFAgNDI5OiBUb28gTWFueSBSZXF1ZXN0cycpO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgLy8gVHJ5IGJyb3dzZXJGZXRjaCBmb3IgYmxvY2tlZCByZXF1ZXN0c1xyXG4gICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDQwMyB8fCByZXNwb25zZS5zdGF0dXMgPT09IDUwMykge1xyXG4gICAgICAgICAgICBpZiAodHlwZW9mIGJyb3dzZXJGZXRjaCA9PT0gJ2Z1bmN0aW9uJykge1xyXG4gICAgICAgICAgICAgICAgY29uc29sZS5sb2coJ1tFLUhlbnRhaV0gQmxvY2tlZCwgdHJ5aW5nIGJyb3dzZXJGZXRjaC4uLicpO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZSh1cmwsIHJldHJpZXMsIHRydWUsIGZhc3QpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XHJcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c306ICR7cmVzcG9uc2Uuc3RhdHVzVGV4dH1gKTtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGNvbnN0IHRleHQgPSBhd2FpdCByZXNwb25zZS50ZXh0KCk7XHJcblxyXG4gICAgICAgIC8vIERldGVjdCBjb250ZW50IHdhcm5pbmcgcGFnZSBhbmQgYnlwYXNzIGl0IChvbmx5IHRyeSBvbmNlKVxyXG4gICAgICAgIGlmICh0ZXh0LmluY2x1ZGVzKCdDb250ZW50IFdhcm5pbmcnKSAmJiB0ZXh0LmluY2x1ZGVzKCdWaWV3IEdhbGxlcnknKSAmJiAhdXJsLmluY2x1ZGVzKCdudz0nKSkge1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZygnW0UtSGVudGFpXSBDb250ZW50IHdhcm5pbmcgZGV0ZWN0ZWQsIGFkZGluZyBudz1hbHdheXMgdG8gYnlwYXNzJyk7XHJcbiAgICAgICAgICAgIGNvbnN0IHNlcGFyYXRvciA9IHVybC5pbmNsdWRlcygnPycpID8gJyYnIDogJz8nO1xyXG4gICAgICAgICAgICBjb25zdCBieXBhc3NVcmwgPSB1cmwgKyBzZXBhcmF0b3IgKyAnbnc9YWx3YXlzJztcclxuICAgICAgICAgICAgYXdhaXQgZGVsYXkoMjAwKTtcclxuICAgICAgICAgICAgcmV0dXJuIGZldGNoUGFnZShieXBhc3NVcmwsIHJldHJpZXMsIHVzZUJyb3dzZXIsIGZhc3QpO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgLy8gSWYgc3RpbGwgc2hvd2luZyB3YXJuaW5nIGFmdGVyIGJ5cGFzcyBhdHRlbXB0LCBza2lwXHJcbiAgICAgICAgaWYgKHRleHQuaW5jbHVkZXMoJ0NvbnRlbnQgV2FybmluZycpICYmIHRleHQuaW5jbHVkZXMoJ1ZpZXcgR2FsbGVyeScpKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUud2FybignW0UtSGVudGFpXSBDb250ZW50IHdhcm5pbmcgYnlwYXNzIGZhaWxlZCcpO1xyXG4gICAgICAgICAgICB0aHJvdyBuZXcgRXJyb3IoJ0NvbnRlbnQgd2FybmluZyBwYWdlIHJlcXVpcmVzIG1hbnVhbCBhY2tub3dsZWRnbWVudCcpO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIHRleHQ7XHJcbiAgICB9IGNhdGNoIChlcnJvcikge1xyXG4gICAgICAgIGlmIChyZXRyaWVzID4gMCAmJiB0eXBlb2YgYnJvd3NlckZldGNoID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKCdbRS1IZW50YWldIENvbm5lY3Rpb24gZXJyb3IsIHRyeWluZyBicm93c2VyRmV0Y2g6JywgZXJyb3IubWVzc2FnZSk7XHJcbiAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSwgdHJ1ZSwgZmFzdCk7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHRocm93IGVycm9yO1xyXG4gICAgfVxyXG59XHJcblxyXG4vKipcclxuICogUGFyc2UgSFRNTCBkb2N1bWVudFxyXG4gKi9cclxuZnVuY3Rpb24gcGFyc2VIVE1MRG9jKGh0bWwpIHtcclxuICAgIGNvbnN0IGdsb2JhbFBhcnNlSFRNTCA9IHR5cGVvZiBwYXJzZUhUTUwgIT09ICd1bmRlZmluZWQnID8gcGFyc2VIVE1MIDogbnVsbDtcclxuICAgIGlmIChnbG9iYWxQYXJzZUhUTUwpIHtcclxuICAgICAgICByZXR1cm4gZ2xvYmFsUGFyc2VIVE1MKGh0bWwpO1xyXG4gICAgfVxyXG4gICAgY29uc3QgcGFyc2VyID0gbmV3IERPTVBhcnNlcigpO1xyXG4gICAgcmV0dXJuIHBhcnNlci5wYXJzZUZyb21TdHJpbmcoaHRtbCwgJ3RleHQvaHRtbCcpO1xyXG59XHJcblxyXG4vKipcclxuICogRXh0cmFjdCBnYWxsZXJ5IElEIGZyb20gVVJMIGxpa2UgL2cvMTIzNDUvYWJjZGVmL1xyXG4gKi9cclxuZnVuY3Rpb24gZXh0cmFjdEdhbGxlcnlJZCh1cmwpIHtcclxuICAgIGNvbnN0IG1hdGNoID0gdXJsLm1hdGNoKC9cXC9nXFwvKFxcZCspXFwvKFthLWYwLTldKykvKTtcclxuICAgIGlmIChtYXRjaCkge1xyXG4gICAgICAgIHJldHVybiBgJHttYXRjaFsxXX0vJHttYXRjaFsyXX1gO1xyXG4gICAgfVxyXG4gICAgLy8gRmFsbGJhY2s6IGp1c3QgdGhlIG51bWJlclxyXG4gICAgY29uc3QgbnVtTWF0Y2ggPSB1cmwubWF0Y2goL1xcL2dcXC8oXFxkKykvKTtcclxuICAgIHJldHVybiBudW1NYXRjaCA/IG51bU1hdGNoWzFdIDogbnVsbDtcclxufVxyXG5cclxuLyoqXHJcbiAqIFBhcnNlIGdhbGxlcnkgbGlzdCBmcm9tIHNlYXJjaCByZXN1bHRzICh0YWJsZS5pdGcgbGF5b3V0KVxyXG4gKi9cclxuZnVuY3Rpb24gcGFyc2VHYWxsZXJ5TGlzdChkb2MpIHtcclxuICAgIGNvbnN0IGl0ZW1zID0gW107XHJcbiAgICBjb25zdCBzZWVuSWRzID0gbmV3IFNldCgpO1xyXG5cclxuICAgIC8vIEUtSGVudGFpIHVzZXMgdGFibGUuaXRnIHdpdGggcm93cyBjb250YWluaW5nIGdhbGxlcmllc1xyXG4gICAgLy8gRWFjaCByb3cgaGFzOiBjYXRlZ29yeSwgdGh1bWJuYWlsLCB0aXRsZSBsaW5rXHJcbiAgICBjb25zdCBnYWxsZXJ5Um93cyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKCd0YWJsZS5pdGcgdHInKTtcclxuXHJcbiAgICBmb3IgKGNvbnN0IHJvdyBvZiBnYWxsZXJ5Um93cykge1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIC8vIExvb2sgZm9yIHRoZSB0aXRsZSBsaW5rIGluIHRkLmdsM2MgKG9yIHNpbWlsYXIpXHJcbiAgICAgICAgICAgIGNvbnN0IGxpbmtFbCA9IHJvdy5xdWVyeVNlbGVjdG9yKCd0ZC5nbDNjIGEnKSB8fFxyXG4gICAgICAgICAgICAgICAgcm93LnF1ZXJ5U2VsZWN0b3IoJ3RkLmdsbmFtZSBhJykgfHxcclxuICAgICAgICAgICAgICAgIHJvdy5xdWVyeVNlbGVjdG9yKCdhW2hyZWYqPVwiL2cvXCJdJyk7XHJcblxyXG4gICAgICAgICAgICBpZiAoIWxpbmtFbCkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBocmVmID0gbGlua0VsLmhyZWYgfHwgbGlua0VsLmdldEF0dHJpYnV0ZSgnaHJlZicpIHx8ICcnO1xyXG4gICAgICAgICAgICBjb25zdCBpZCA9IGV4dHJhY3RHYWxsZXJ5SWQoaHJlZik7XHJcbiAgICAgICAgICAgIGlmICghaWQgfHwgc2Vlbklkcy5oYXMoaWQpKSBjb250aW51ZTtcclxuICAgICAgICAgICAgc2Vlbklkcy5hZGQoaWQpO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgdGl0bGUgPSBsaW5rRWwudGV4dENvbnRlbnQ/LnRyaW0oKSB8fCBgR2FsbGVyeSAke2lkfWA7XHJcblxyXG4gICAgICAgICAgICAvLyBGaW5kIHRodW1ibmFpbCBpbWFnZVxyXG4gICAgICAgICAgICBjb25zdCBpbWdFbCA9IHJvdy5xdWVyeVNlbGVjdG9yKCdpbWcnKTtcclxuICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gaW1nRWw/LmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCBpbWdFbD8uc3JjIHx8ICcnO1xyXG4gICAgICAgICAgICBpZiAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLy8nKSkge1xyXG4gICAgICAgICAgICAgICAgY292ZXJVcmwgPSAnaHR0cHM6JyArIGNvdmVyVXJsO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBJZiBzdGlsbCBubyBjb3ZlciwgdHJ5IGlubGluZSBzdHlsZSBiYWNrZ3JvdW5kXHJcbiAgICAgICAgICAgIGlmICghY292ZXJVcmwpIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHRodW1iRGl2ID0gcm93LnF1ZXJ5U2VsZWN0b3IoJy5nbDFjIGRpdiwgLmdsdGh1bWIgZGl2Jyk7XHJcbiAgICAgICAgICAgICAgICBpZiAodGh1bWJEaXYpIHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBzdHlsZSA9IHRodW1iRGl2LmdldEF0dHJpYnV0ZSgnc3R5bGUnKSB8fCAnJztcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBiZ01hdGNoID0gc3R5bGUubWF0Y2goL3VybFxcKChbXildKylcXCkvKTtcclxuICAgICAgICAgICAgICAgICAgICBpZiAoYmdNYXRjaCkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBjb3ZlclVybCA9IGJnTWF0Y2hbMV0ucmVwbGFjZSgvWydcIl0vZywgJycpO1xyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgaXRlbXMucHVzaCh7XHJcbiAgICAgICAgICAgICAgICBpZCxcclxuICAgICAgICAgICAgICAgIHRpdGxlOiB0aXRsZS5yZXBsYWNlKC9cXHMrL2csICcgJykudHJpbSgpLFxyXG4gICAgICAgICAgICAgICAgY292ZXJVcmwsXHJcbiAgICAgICAgICAgICAgICB1cmw6IGhyZWYuc3RhcnRzV2l0aCgnaHR0cCcpID8gaHJlZiA6IEJBU0VfVVJMICsgaHJlZixcclxuICAgICAgICAgICAgfSk7XHJcbiAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICBjb25zb2xlLmVycm9yKCdbRS1IZW50YWldIEVycm9yIHBhcnNpbmcgZ2FsbGVyeSBpdGVtOicsIGUpO1xyXG4gICAgICAgIH1cclxuICAgIH1cclxuXHJcbiAgICByZXR1cm4gaXRlbXM7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBDaGVjayBpZiB0aGVyZSdzIGEgbmV4dCBwYWdlXHJcbiAqL1xyXG5mdW5jdGlvbiBoYXNOZXh0UGFnZShkb2MpIHtcclxuICAgIC8vIEUtSGVudGFpIHVzZXMgYSN1bmV4dCBmb3IgbmV4dCBwYWdlXHJcbiAgICBjb25zdCBuZXh0TGluayA9IGRvYy5xdWVyeVNlbGVjdG9yKCdhI3VuZXh0Jyk7XHJcbiAgICBpZiAobmV4dExpbmspIHtcclxuICAgICAgICBjb25zdCBocmVmID0gbmV4dExpbmsuZ2V0QXR0cmlidXRlKCdocmVmJyk7XHJcbiAgICAgICAgcmV0dXJuICEhaHJlZiAmJiBocmVmICE9PSAnJztcclxuICAgIH1cclxuICAgIHJldHVybiBmYWxzZTtcclxufVxyXG5cclxuLyoqXHJcbiAqIEV4dHJhY3QgdGhlIG5leHQgY3Vyc29yIGZyb20gcGFnaW5hdGlvbiBsaW5rXHJcbiAqL1xyXG5mdW5jdGlvbiBnZXROZXh0Q3Vyc29yKGRvYykge1xyXG4gICAgY29uc3QgbmV4dExpbmsgPSBkb2MucXVlcnlTZWxlY3RvcignYSN1bmV4dCcpO1xyXG4gICAgaWYgKG5leHRMaW5rKSB7XHJcbiAgICAgICAgY29uc3QgaHJlZiA9IG5leHRMaW5rLmdldEF0dHJpYnV0ZSgnaHJlZicpO1xyXG4gICAgICAgIGlmIChocmVmKSB7XHJcbiAgICAgICAgICAgIC8vIEV4dHJhY3QgP25leHQ9WFhYWFggcGFyYW1ldGVyXHJcbiAgICAgICAgICAgIGNvbnN0IG1hdGNoID0gaHJlZi5tYXRjaCgvWz8mXW5leHQ9KFxcZCspLyk7XHJcbiAgICAgICAgICAgIGlmIChtYXRjaCkge1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuIG1hdGNoWzFdO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG4gICAgfVxyXG4gICAgcmV0dXJuIG51bGw7XHJcbn1cclxuXHJcbi8qKlxyXG4gKiBHZXQgdG90YWwgcGFnZXMgZnJvbSBwYWdpbmF0aW9uIHRhYmxlICh0YWJsZS5wdHQpXHJcbiAqL1xyXG5mdW5jdGlvbiBnZXRUb3RhbFBhZ2VzKGRvYykge1xyXG4gICAgdHJ5IHtcclxuICAgICAgICBjb25zdCBwYWdpbmF0aW9uVGFibGUgPSBkb2MucXVlcnlTZWxlY3RvcigndGFibGUucHR0Jyk7XHJcbiAgICAgICAgaWYgKCFwYWdpbmF0aW9uVGFibGUpIHJldHVybiAxO1xyXG5cclxuICAgICAgICBjb25zdCB0ZHMgPSBwYWdpbmF0aW9uVGFibGUucXVlcnlTZWxlY3RvckFsbCgndGQnKTtcclxuICAgICAgICBsZXQgbWF4UGFnZSA9IDE7XHJcblxyXG4gICAgICAgIGZvciAoY29uc3QgdGQgb2YgdGRzKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHRleHQgPSB0ZC50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgICAgICBpZiAoL15cXGQrJC8udGVzdCh0ZXh0KSkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcGFnZU51bSA9IHBhcnNlSW50KHRleHQpO1xyXG4gICAgICAgICAgICAgICAgaWYgKHBhZ2VOdW0gPiBtYXhQYWdlKSBtYXhQYWdlID0gcGFnZU51bTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgY29uc3QgbGluayA9IHRkLnF1ZXJ5U2VsZWN0b3IoJ2EnKTtcclxuICAgICAgICAgICAgaWYgKGxpbmspIHtcclxuICAgICAgICAgICAgICAgIGNvbnN0IGhyZWYgPSBsaW5rLmdldEF0dHJpYnV0ZSgnaHJlZicpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9bPyZdcD0oXFxkKykvKTtcclxuICAgICAgICAgICAgICAgIGlmIChtYXRjaCkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHBhZ2VOdW0gPSBwYXJzZUludChtYXRjaFsxXSkgKyAxOyAvLyBwIGlzIDAtaW5kZXhlZFxyXG4gICAgICAgICAgICAgICAgICAgIGlmIChwYWdlTnVtID4gbWF4UGFnZSkgbWF4UGFnZSA9IHBhZ2VOdW07XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIHJldHVybiBtYXhQYWdlO1xyXG4gICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgIHJldHVybiAxO1xyXG4gICAgfVxyXG59XHJcbi8vIFNlcXVlbnRpYWwgdmlld2VyIGNyYXdsaW5nIHVzaW5nIHBlcnNpc3RlbnQgYnJvd3NlciBzZXNzaW9uXHJcbi8vIE11Y2ggZmFzdGVyIHRoYW4gY3JlYXRpbmcgbmV3IGJyb3dzZXIgd2luZG93IGZvciBlYWNoIHJlcXVlc3RcclxuYXN5bmMgZnVuY3Rpb24gZ2V0Q2hhcHRlclBhZ2VzTGVnYWN5KGNoYXB0ZXJJZCkge1xyXG4gICAgY29uc3QgYmFzZUdhbGxlcnlVcmwgPSBgJHtCQVNFX1VSTH0vZy8ke2NoYXB0ZXJJZH0vYDtcclxuXHJcbiAgICAvLyBDb2xsZWN0IGFsbCB2aWV3ZXIgVVJMcyBmcm9tIGdhbGxlcnkgcGFnZXNcclxuICAgIC8vIFJldHVybnMgdmlld2VyIFVSTHMgZGlyZWN0bHkgLSBnZXRJbWFnZVVybCB3aWxsIHJlc29sdmUgdGhlbSBvbi1kZW1hbmRcclxuICAgIGNvbnN0IGFsbFZpZXdlclVybHMgPSBbXTtcclxuICAgIGxldCBnYWxsZXJ5UGFnZVVybCA9IGJhc2VHYWxsZXJ5VXJsO1xyXG4gICAgbGV0IHBhZ2VOdW0gPSAwO1xyXG5cclxuICAgIGNvbnNvbGUubG9nKGBbRS1IZW50YWldIENvbGxlY3Rpbmcgdmlld2VyIFVSTHMgZnJvbSBnYWxsZXJ5Li4uYCk7XHJcblxyXG4gICAgd2hpbGUgKGdhbGxlcnlQYWdlVXJsKSB7XHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgcmVzcG9uc2UgPSBhd2FpdCBzZXJ2ZXJGZXRjaChnYWxsZXJ5UGFnZVVybCk7XHJcbiAgICAgICAgICAgIGlmICghcmVzcG9uc2Uub2spIHtcclxuICAgICAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoYFtFLUhlbnRhaV0gR2FsbGVyeSBmZXRjaCBmYWlsZWQ6ICR7cmVzcG9uc2Uuc3RhdHVzfWApO1xyXG4gICAgICAgICAgICAgICAgYnJlYWs7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGdhbGxlcnlIdG1sID0gYXdhaXQgcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgICAgICAgICBjb25zdCBnYWxsZXJ5RG9jID0gcGFyc2VIVE1MRG9jKGdhbGxlcnlIdG1sKTtcclxuICAgICAgICAgICAgY29uc3Qgdmlld2VyTGlua3MgPSBnYWxsZXJ5RG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJ2RpdiNnZHQgYVtocmVmKj1cIi9zL1wiXScpO1xyXG5cclxuICAgICAgICAgICAgZm9yIChjb25zdCBsaW5rIG9mIHZpZXdlckxpbmtzKSB7XHJcbiAgICAgICAgICAgICAgICBsZXQgaHJlZiA9IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJyk7XHJcbiAgICAgICAgICAgICAgICBpZiAoaHJlZiAmJiAhYWxsVmlld2VyVXJscy5pbmNsdWRlcyhocmVmKSkge1xyXG4gICAgICAgICAgICAgICAgICAgIGFsbFZpZXdlclVybHMucHVzaChocmVmLnN0YXJ0c1dpdGgoJ2h0dHAnKSA/IGhyZWYgOiBCQVNFX1VSTCArIGhyZWYpO1xyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgW0UtSGVudGFpXSBHYWxsZXJ5IHBhZ2UgJHtwYWdlTnVtfTogJHt2aWV3ZXJMaW5rcy5sZW5ndGh9IFVSTHMgKHRvdGFsOiAke2FsbFZpZXdlclVybHMubGVuZ3RofSlgKTtcclxuXHJcbiAgICAgICAgICAgIC8vIEZpbmQgbmV4dCBnYWxsZXJ5IHBhZ2VcclxuICAgICAgICAgICAgY29uc3QgcGFnaW5hdGlvbkxpbmtzID0gZ2FsbGVyeURvYy5xdWVyeVNlbGVjdG9yQWxsKCd0YWJsZS5wdHQgdGQgYScpO1xyXG4gICAgICAgICAgICBsZXQgaGFzTmV4dCA9IGZhbHNlO1xyXG4gICAgICAgICAgICBmb3IgKGNvbnN0IGxpbmsgb2YgcGFnaW5hdGlvbkxpbmtzKSB7XHJcbiAgICAgICAgICAgICAgICBpZiAobGluay50ZXh0Q29udGVudD8udHJpbSgpID09PSAnPicpIHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBuZXh0SHJlZiA9IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJyk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKG5leHRIcmVmICYmIG5leHRIcmVmICE9PSBnYWxsZXJ5UGFnZVVybCkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBnYWxsZXJ5UGFnZVVybCA9IG5leHRIcmVmLnN0YXJ0c1dpdGgoJ2h0dHAnKSA/IG5leHRIcmVmIDogQkFTRV9VUkwgKyBuZXh0SHJlZjtcclxuICAgICAgICAgICAgICAgICAgICAgICAgaGFzTmV4dCA9IHRydWU7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGJyZWFrO1xyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICBpZiAoIWhhc05leHQpIGdhbGxlcnlQYWdlVXJsID0gbnVsbDtcclxuICAgICAgICAgICAgcGFnZU51bSsrO1xyXG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgY29uc29sZS5lcnJvcihgW0UtSGVudGFpXSBHYWxsZXJ5IGZldGNoIGVycm9yOmAsIGUubWVzc2FnZSk7XHJcbiAgICAgICAgICAgIGJyZWFrO1xyXG4gICAgICAgIH1cclxuICAgIH1cclxuXHJcbiAgICBjb25zb2xlLmxvZyhgW0UtSGVudGFpXSBDb2xsZWN0ZWQgJHthbGxWaWV3ZXJVcmxzLmxlbmd0aH0gdmlld2VyIFVSTHMgKGxhenkgcmVzb2x1dGlvbilgKTtcclxuICAgIHJldHVybiBhbGxWaWV3ZXJVcmxzO1xyXG59XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuXHJcbiAgICBub3JtYWxpemVUYWNoaVVSTChyYXdJZCwgdGl0bGUpIHtcclxuICAgICAgICAvLyBFLUhlbnRhaSBJRHMgY2FuIGJlIGxpa2UgXCIxMjM0NS9hYmNkZWZcIiBvciBqdXN0IFwiMTIzNDVcIlxyXG4gICAgICAgIGNvbnN0IG1hdGNoID0gcmF3SWQubWF0Y2goLyhcXGQrKSg/OlxcLyhbYS1mMC05XSspKT8vKTtcclxuICAgICAgICBpZiAobWF0Y2gpIHtcclxuICAgICAgICAgICAgcmV0dXJuIG1hdGNoWzJdID8gYCR7bWF0Y2hbMV19LyR7bWF0Y2hbMl19YCA6IG1hdGNoWzFdO1xyXG4gICAgICAgIH1cclxuICAgICAgICByZXR1cm4gcmF3SWQ7XHJcbiAgICB9LFxyXG5cclxuICAgIGdldFRhY2hpeW9taVNvdXJjZU5hbWVzKCkge1xyXG4gICAgICAgIHJldHVybiBbXHJcbiAgICAgICAgICAgICdFLUhlbnRhaScsXHJcbiAgICAgICAgICAgICdFSGVudGFpJyxcclxuICAgICAgICAgICAgJ2UtaGVudGFpJyxcclxuICAgICAgICAgICAgJ2VoZW50YWknXHJcbiAgICAgICAgXTtcclxuICAgIH0sXHJcblxyXG4gICAgZ2V0SW1hZ2VIZWFkZXJzKCkge1xyXG4gICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICdSZWZlcmVyJzogQkFTRV9VUkwgKyAnLycsXHJcbiAgICAgICAgfTtcclxuICAgIH0sXHJcblxyXG4gICAgZ2V0RmlsdGVycygpIHtcclxuICAgICAgICByZXR1cm4gW1xyXG4gICAgICAgICAgICB7XHJcbiAgICAgICAgICAgICAgICBpZDogJ2NhdGVnb3J5JyxcclxuICAgICAgICAgICAgICAgIGxhYmVsOiAnQ2F0ZWdvcnknLFxyXG4gICAgICAgICAgICAgICAgdHlwZTogJ3NlbGVjdCcsXHJcbiAgICAgICAgICAgICAgICBvcHRpb25zOiBbXHJcbiAgICAgICAgICAgICAgICAgICAgeyB2YWx1ZTogJycsIGxhYmVsOiAnQWxsJyB9LFxyXG4gICAgICAgICAgICAgICAgICAgIHsgdmFsdWU6ICdkb3VqaW5zaGknLCBsYWJlbDogJ0RvdWppbnNoaScgfSxcclxuICAgICAgICAgICAgICAgICAgICB7IHZhbHVlOiAnbWFuZ2EnLCBsYWJlbDogJ01hbmdhJyB9LFxyXG4gICAgICAgICAgICAgICAgICAgIHsgdmFsdWU6ICdhcnRpc3RjZycsIGxhYmVsOiAnQXJ0aXN0IENHJyB9LFxyXG4gICAgICAgICAgICAgICAgICAgIHsgdmFsdWU6ICdnYW1lY2cnLCBsYWJlbDogJ0dhbWUgQ0cnIH0sXHJcbiAgICAgICAgICAgICAgICAgICAgeyB2YWx1ZTogJ3dlc3Rlcm4nLCBsYWJlbDogJ1dlc3Rlcm4nIH0sXHJcbiAgICAgICAgICAgICAgICAgICAgeyB2YWx1ZTogJ25vbi1oJywgbGFiZWw6ICdOb24tSCcgfSxcclxuICAgICAgICAgICAgICAgICAgICB7IHZhbHVlOiAnaW1hZ2VzZXQnLCBsYWJlbDogJ0ltYWdlIFNldCcgfSxcclxuICAgICAgICAgICAgICAgICAgICB7IHZhbHVlOiAnY29zcGxheScsIGxhYmVsOiAnQ29zcGxheScgfSxcclxuICAgICAgICAgICAgICAgICAgICB7IHZhbHVlOiAnYXNpYW5wb3JuJywgbGFiZWw6ICdBc2lhbiBQb3JuJyB9LFxyXG4gICAgICAgICAgICAgICAgICAgIHsgdmFsdWU6ICdtaXNjJywgbGFiZWw6ICdNaXNjJyB9LFxyXG4gICAgICAgICAgICAgICAgXSxcclxuICAgICAgICAgICAgICAgIGRlZmF1bHQ6ICcnXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgICAgIHtcclxuICAgICAgICAgICAgICAgIGlkOiAnbWluUmF0aW5nJyxcclxuICAgICAgICAgICAgICAgIGxhYmVsOiAnTWluaW11bSBSYXRpbmcnLFxyXG4gICAgICAgICAgICAgICAgdHlwZTogJ3NlbGVjdCcsXHJcbiAgICAgICAgICAgICAgICBvcHRpb25zOiBbXHJcbiAgICAgICAgICAgICAgICAgICAgeyB2YWx1ZTogJycsIGxhYmVsOiAnQW55JyB9LFxyXG4gICAgICAgICAgICAgICAgICAgIHsgdmFsdWU6ICcyJywgbGFiZWw6ICcyKyBTdGFycycgfSxcclxuICAgICAgICAgICAgICAgICAgICB7IHZhbHVlOiAnMycsIGxhYmVsOiAnMysgU3RhcnMnIH0sXHJcbiAgICAgICAgICAgICAgICAgICAgeyB2YWx1ZTogJzQnLCBsYWJlbDogJzQrIFN0YXJzJyB9LFxyXG4gICAgICAgICAgICAgICAgICAgIHsgdmFsdWU6ICc1JywgbGFiZWw6ICc1IFN0YXJzJyB9LFxyXG4gICAgICAgICAgICAgICAgXSxcclxuICAgICAgICAgICAgICAgIGRlZmF1bHQ6ICcnXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgXTtcclxuICAgIH0sXHJcblxyXG4gICAgYXN5bmMgZ2V0UG9wdWxhck1hbmdhKHBhZ2UsIGZpbHRlcnMgPSB7fSkge1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIC8vIEJ1aWxkIGJhc2UgVVJMIC0gRS1IZW50YWkgdXNlcyBjdXJzb3ItYmFzZWQgcGFnaW5hdGlvbiAoP25leHQ9SUQpXHJcbiAgICAgICAgICAgIGxldCB1cmwgPSBgJHtCQVNFX1VSTH0vP2Zfc2VhcmNoPWVuZ2xpc2hgO1xyXG5cclxuICAgICAgICAgICAgLy8gRm9yIHBhZ2UgMSwgcmVzZXQgY3Vyc29yLiBGb3Igc3Vic2VxdWVudCBwYWdlcywgdXNlIHN0b3JlZCBjdXJzb3IuXHJcbiAgICAgICAgICAgIGlmIChwYWdlID09PSAxKSB7XHJcbiAgICAgICAgICAgICAgICBwYWdpbmF0aW9uQ3Vyc29ycy5wb3B1bGFyID0gbnVsbDtcclxuICAgICAgICAgICAgfSBlbHNlIGlmIChwYWdpbmF0aW9uQ3Vyc29ycy5wb3B1bGFyKSB7XHJcbiAgICAgICAgICAgICAgICB1cmwgKz0gYCZuZXh0PSR7cGFnaW5hdGlvbkN1cnNvcnMucG9wdWxhcn1gO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBBZGQgZmlsdGVyc1xyXG4gICAgICAgICAgICBpZiAoZmlsdGVycy5jYXRlZ29yeSkge1xyXG4gICAgICAgICAgICAgICAgdXJsICs9IGAmZl9jYXRzPSR7ZmlsdGVycy5jYXRlZ29yeX1gO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGlmIChmaWx0ZXJzLm1pblJhdGluZykge1xyXG4gICAgICAgICAgICAgICAgdXJsICs9IGAmZl9zcmRkPSR7ZmlsdGVycy5taW5SYXRpbmd9YDtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFtFLUhlbnRhaV0gZ2V0UG9wdWxhck1hbmdhIHBhZ2U9JHtwYWdlfSwgY3Vyc29yPSR7cGFnaW5hdGlvbkN1cnNvcnMucG9wdWxhcn0sIFVSTD0ke3VybH1gKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgLy8gRXh0cmFjdCBhbmQgc3RvcmUgbmV4dCBjdXJzb3IgZm9yIHBhZ2luYXRpb25cclxuICAgICAgICAgICAgcGFnaW5hdGlvbkN1cnNvcnMucG9wdWxhciA9IGdldE5leHRDdXJzb3IoZG9jKTtcclxuXHJcbiAgICAgICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICAgICBtYW5nYTogcGFyc2VHYWxsZXJ5TGlzdChkb2MpLFxyXG4gICAgICAgICAgICAgICAgaGFzTmV4dFBhZ2U6IGhhc05leHRQYWdlKGRvYyksXHJcbiAgICAgICAgICAgIH07XHJcbiAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICBjb25zb2xlLmVycm9yKCdbRS1IZW50YWldIGdldFBvcHVsYXJNYW5nYSBmYWlsZWQ6JywgZSk7XHJcbiAgICAgICAgICAgIHRocm93IGU7XHJcbiAgICAgICAgfVxyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBnZXRMYXRlc3RNYW5nYShwYWdlLCBmaWx0ZXJzID0ge30pIHtcclxuICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAvLyBCdWlsZCBiYXNlIFVSTCAtIEUtSGVudGFpIHVzZXMgY3Vyc29yLWJhc2VkIHBhZ2luYXRpb24gKD9uZXh0PUlEKVxyXG4gICAgICAgICAgICBsZXQgdXJsID0gYCR7QkFTRV9VUkx9L2A7XHJcblxyXG4gICAgICAgICAgICAvLyBGb3IgcGFnZSAxLCByZXNldCBjdXJzb3IuIEZvciBzdWJzZXF1ZW50IHBhZ2VzLCB1c2Ugc3RvcmVkIGN1cnNvci5cclxuICAgICAgICAgICAgaWYgKHBhZ2UgPT09IDEpIHtcclxuICAgICAgICAgICAgICAgIHBhZ2luYXRpb25DdXJzb3JzLmxhdGVzdCA9IG51bGw7XHJcbiAgICAgICAgICAgIH0gZWxzZSBpZiAocGFnaW5hdGlvbkN1cnNvcnMubGF0ZXN0KSB7XHJcbiAgICAgICAgICAgICAgICB1cmwgKz0gYD9uZXh0PSR7cGFnaW5hdGlvbkN1cnNvcnMubGF0ZXN0fWA7XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vIEFkZCBmaWx0ZXJzXHJcbiAgICAgICAgICAgIGNvbnN0IGhhc1F1ZXJ5ID0gdXJsLmluY2x1ZGVzKCc/Jyk7XHJcbiAgICAgICAgICAgIGlmIChmaWx0ZXJzLmNhdGVnb3J5KSB7XHJcbiAgICAgICAgICAgICAgICB1cmwgKz0gKGhhc1F1ZXJ5ID8gJyYnIDogJz8nKSArIGBmX2NhdHM9JHtmaWx0ZXJzLmNhdGVnb3J5fWA7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgaWYgKGZpbHRlcnMubWluUmF0aW5nKSB7XHJcbiAgICAgICAgICAgICAgICB1cmwgKz0gKHVybC5pbmNsdWRlcygnPycpID8gJyYnIDogJz8nKSArIGBmX3NyZGQ9JHtmaWx0ZXJzLm1pblJhdGluZ31gO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgW0UtSGVudGFpXSBnZXRMYXRlc3RNYW5nYSBwYWdlPSR7cGFnZX0sIGN1cnNvcj0ke3BhZ2luYXRpb25DdXJzb3JzLmxhdGVzdH0sIFVSTD0ke3VybH1gKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgLy8gRXh0cmFjdCBhbmQgc3RvcmUgbmV4dCBjdXJzb3IgZm9yIHBhZ2luYXRpb25cclxuICAgICAgICAgICAgcGFnaW5hdGlvbkN1cnNvcnMubGF0ZXN0ID0gZ2V0TmV4dEN1cnNvcihkb2MpO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgICAgIG1hbmdhOiBwYXJzZUdhbGxlcnlMaXN0KGRvYyksXHJcbiAgICAgICAgICAgICAgICBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jKSxcclxuICAgICAgICAgICAgfTtcclxuICAgICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoJ1tFLUhlbnRhaV0gZ2V0TGF0ZXN0TWFuZ2EgZmFpbGVkOicsIGUpO1xyXG4gICAgICAgICAgICB0aHJvdyBlO1xyXG4gICAgICAgIH1cclxuICAgIH0sXHJcblxyXG4gICAgYXN5bmMgc2VhcmNoTWFuZ2EocXVlcnksIHBhZ2UsIGZpbHRlcnMgPSB7fSkge1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHNlYXJjaFF1ZXJ5ID0gZW5jb2RlVVJJQ29tcG9uZW50KHF1ZXJ5KTtcclxuICAgICAgICAgICAgbGV0IHVybCA9IGAke0JBU0VfVVJMfS8/Zl9zZWFyY2g9JHtzZWFyY2hRdWVyeX1gO1xyXG5cclxuICAgICAgICAgICAgLy8gVXNlIHBlci1xdWVyeSBjdXJzb3IgZm9yIHNlYXJjaCBwYWdpbmF0aW9uXHJcbiAgICAgICAgICAgIGNvbnN0IHF1ZXJ5S2V5ID0gcXVlcnkudG9Mb3dlckNhc2UoKS50cmltKCk7XHJcbiAgICAgICAgICAgIGlmIChwYWdlID09PSAxKSB7XHJcbiAgICAgICAgICAgICAgICBwYWdpbmF0aW9uQ3Vyc29ycy5zZWFyY2hbcXVlcnlLZXldID0gbnVsbDtcclxuICAgICAgICAgICAgfSBlbHNlIGlmIChwYWdpbmF0aW9uQ3Vyc29ycy5zZWFyY2hbcXVlcnlLZXldKSB7XHJcbiAgICAgICAgICAgICAgICB1cmwgKz0gYCZuZXh0PSR7cGFnaW5hdGlvbkN1cnNvcnMuc2VhcmNoW3F1ZXJ5S2V5XX1gO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBBZGQgZmlsdGVyc1xyXG4gICAgICAgICAgICBpZiAoZmlsdGVycy5jYXRlZ29yeSkge1xyXG4gICAgICAgICAgICAgICAgdXJsICs9IGAmZl9jYXRzPSR7ZmlsdGVycy5jYXRlZ29yeX1gO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIGlmIChmaWx0ZXJzLm1pblJhdGluZykge1xyXG4gICAgICAgICAgICAgICAgdXJsICs9IGAmZl9zcmRkPSR7ZmlsdGVycy5taW5SYXRpbmd9YDtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFtFLUhlbnRhaV0gc2VhcmNoTWFuZ2EgcGFnZT0ke3BhZ2V9LCBxdWVyeT1cIiR7cXVlcnl9XCIsIFVSTD0ke3VybH1gKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICAgICAgLy8gRXh0cmFjdCBhbmQgc3RvcmUgbmV4dCBjdXJzb3IgZm9yIHBhZ2luYXRpb25cclxuICAgICAgICAgICAgcGFnaW5hdGlvbkN1cnNvcnMuc2VhcmNoW3F1ZXJ5S2V5XSA9IGdldE5leHRDdXJzb3IoZG9jKTtcclxuXHJcbiAgICAgICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICAgICBtYW5nYTogcGFyc2VHYWxsZXJ5TGlzdChkb2MpLFxyXG4gICAgICAgICAgICAgICAgaGFzTmV4dFBhZ2U6IGhhc05leHRQYWdlKGRvYyksXHJcbiAgICAgICAgICAgIH07XHJcbiAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICBjb25zb2xlLmVycm9yKCdbRS1IZW50YWldIHNlYXJjaE1hbmdhIGZhaWxlZDonLCBlKTtcclxuICAgICAgICAgICAgdGhyb3cgZTtcclxuICAgICAgICB9XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldE1hbmdhRGV0YWlscyhtYW5nYUlkKSB7XHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7QkFTRV9VUkx9L2cvJHttYW5nYUlkfS9gO1xyXG4gICAgICAgICAgICAvLyBQbGFpbiBmZXRjaCBmb3IgZ2FsbGVyeSBwYWdlIC0gbXVjaCBmYXN0ZXJcclxuICAgICAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICAvLyBUaXRsZSBmcm9tICNnbiAoSmFwYW5lc2UpIG9yICNnaiAoRW5nbGlzaClcclxuICAgICAgICAgICAgY29uc3QgdGl0bGVKcCA9IGRvYy5xdWVyeVNlbGVjdG9yKCcjZ24nKT8udGV4dENvbnRlbnQ/LnRyaW0oKTtcclxuICAgICAgICAgICAgY29uc3QgdGl0bGVFbiA9IGRvYy5xdWVyeVNlbGVjdG9yKCcjZ2onKT8udGV4dENvbnRlbnQ/LnRyaW0oKTtcclxuICAgICAgICAgICAgY29uc3QgdGl0bGUgPSB0aXRsZUVuIHx8IHRpdGxlSnAgfHwgYEdhbGxlcnkgJHttYW5nYUlkfWA7XHJcblxyXG4gICAgICAgICAgICAvLyBDb3ZlciBpbWFnZVxyXG4gICAgICAgICAgICBjb25zdCBjb3ZlckltZyA9IGRvYy5xdWVyeVNlbGVjdG9yKCcjZ2QxIGltZywgI2dkMSBkaXYnKTtcclxuICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gJyc7XHJcbiAgICAgICAgICAgIGlmIChjb3ZlckltZykge1xyXG4gICAgICAgICAgICAgICAgaWYgKGNvdmVySW1nLnRhZ05hbWUgPT09ICdJTUcnKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgY292ZXJVcmwgPSBjb3ZlckltZy5zcmMgfHwgY292ZXJJbWcuZ2V0QXR0cmlidXRlKCdkYXRhLXNyYycpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgfSBlbHNlIHtcclxuICAgICAgICAgICAgICAgICAgICAvLyBCYWNrZ3JvdW5kIGltYWdlIGluIGRpdlxyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHN0eWxlID0gY292ZXJJbWcuZ2V0QXR0cmlidXRlKCdzdHlsZScpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IG1hdGNoID0gc3R5bGUubWF0Y2goL3VybFxcKChbXildKylcXCkvKTtcclxuICAgICAgICAgICAgICAgICAgICBpZiAobWF0Y2gpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY292ZXJVcmwgPSBtYXRjaFsxXS5yZXBsYWNlKC9bJ1wiXS9nLCAnJyk7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAvLyBQYXJzZSBtZXRhZGF0YSBmcm9tICNnZGQgKGRlZmluaXRpb24gbGlzdClcclxuICAgICAgICAgICAgbGV0IHVwbG9hZGVyID0gJyc7XHJcbiAgICAgICAgICAgIGxldCBwb3N0ZWQgPSAnJztcclxuICAgICAgICAgICAgbGV0IHBhZ2VzID0gMDtcclxuICAgICAgICAgICAgbGV0IGNhdGVnb3J5ID0gJyc7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBnZGRSb3dzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJyNnZGQgdHInKTtcclxuICAgICAgICAgICAgZm9yIChjb25zdCByb3cgb2YgZ2RkUm93cykge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgbGFiZWwgPSByb3cucXVlcnlTZWxlY3RvcignLmdkdDEnKT8udGV4dENvbnRlbnQ/LnRvTG93ZXJDYXNlKCkgfHwgJyc7XHJcbiAgICAgICAgICAgICAgICBjb25zdCB2YWx1ZSA9IHJvdy5xdWVyeVNlbGVjdG9yKCcuZ2R0MicpPy50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG5cclxuICAgICAgICAgICAgICAgIGlmIChsYWJlbC5pbmNsdWRlcygncG9zdGVkJykpIHtcclxuICAgICAgICAgICAgICAgICAgICBwb3N0ZWQgPSB2YWx1ZTtcclxuICAgICAgICAgICAgICAgIH0gZWxzZSBpZiAobGFiZWwuaW5jbHVkZXMoJ3VwbG9hZGVyJykpIHtcclxuICAgICAgICAgICAgICAgICAgICB1cGxvYWRlciA9IHZhbHVlO1xyXG4gICAgICAgICAgICAgICAgfSBlbHNlIGlmIChsYWJlbC5pbmNsdWRlcygnbGVuZ3RoJykpIHtcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBtYXRjaCA9IHZhbHVlLm1hdGNoKC8oXFxkKykvKTtcclxuICAgICAgICAgICAgICAgICAgICBpZiAobWF0Y2gpIHBhZ2VzID0gcGFyc2VJbnQobWF0Y2hbMV0pO1xyXG4gICAgICAgICAgICAgICAgfSBlbHNlIGlmIChsYWJlbC5pbmNsdWRlcygnY2F0ZWdvcnknKSkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNhdGVnb3J5ID0gdmFsdWU7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vIFRhZ3MgZnJvbSAjdGFnbGlzdFxyXG4gICAgICAgICAgICBjb25zdCBnZW5yZXMgPSBbXTtcclxuICAgICAgICAgICAgbGV0IGFydGlzdCA9ICcnO1xyXG4gICAgICAgICAgICBsZXQgcGFyb2R5ID0gJyc7XHJcbiAgICAgICAgICAgIGxldCBsYW5ndWFnZSA9ICdlbmdsaXNoJztcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IHRhZ1Jvd3MgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnI3RhZ2xpc3QgdHInKTtcclxuICAgICAgICAgICAgZm9yIChjb25zdCByb3cgb2YgdGFnUm93cykge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgdHlwZUVsID0gcm93LnF1ZXJ5U2VsZWN0b3IoJ3RkLnRjJyk7XHJcbiAgICAgICAgICAgICAgICBjb25zdCB0YWdUeXBlID0gdHlwZUVsPy50ZXh0Q29udGVudD8ucmVwbGFjZSgnOicsICcnKS50cmltKCkudG9Mb3dlckNhc2UoKSB8fCAnJztcclxuICAgICAgICAgICAgICAgIGNvbnN0IHRhZ0xpbmtzID0gcm93LnF1ZXJ5U2VsZWN0b3JBbGwoJ3RkIGEnKTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHRhZ3MgPSBBcnJheS5mcm9tKHRhZ0xpbmtzKS5tYXAoYSA9PiBhLnRleHRDb250ZW50Py50cmltKCkpLmZpbHRlcihCb29sZWFuKTtcclxuXHJcbiAgICAgICAgICAgICAgICBpZiAodGFnVHlwZSA9PT0gJ2FydGlzdCcpIHtcclxuICAgICAgICAgICAgICAgICAgICBhcnRpc3QgPSB0YWdzLmpvaW4oJywgJyk7XHJcbiAgICAgICAgICAgICAgICB9IGVsc2UgaWYgKHRhZ1R5cGUgPT09ICdwYXJvZHknKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgcGFyb2R5ID0gdGFncy5qb2luKCcsICcpO1xyXG4gICAgICAgICAgICAgICAgfSBlbHNlIGlmICh0YWdUeXBlID09PSAnbGFuZ3VhZ2UnKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgY29uc3QgbGFuZyA9IHRhZ3MuZmluZCh0ID0+IHQgIT09ICd0cmFuc2xhdGVkJyk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKGxhbmcpIGxhbmd1YWdlID0gbGFuZztcclxuICAgICAgICAgICAgICAgIH0gZWxzZSBpZiAoWydmZW1hbGUnLCAnbWFsZScsICdtaXhlZCcsICdvdGhlciddLmluY2x1ZGVzKHRhZ1R5cGUpKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgZ2VucmVzLnB1c2goLi4udGFncyk7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGxldCBkZXNjcmlwdGlvbiA9ICcnO1xyXG4gICAgICAgICAgICBpZiAocGFyb2R5KSBkZXNjcmlwdGlvbiArPSBgUGFyb2R5OiAke3Bhcm9keX1cXG5gO1xyXG4gICAgICAgICAgICBpZiAodXBsb2FkZXIpIGRlc2NyaXB0aW9uICs9IGBVcGxvYWRlcjogJHt1cGxvYWRlcn1cXG5gO1xyXG4gICAgICAgICAgICBpZiAocG9zdGVkKSBkZXNjcmlwdGlvbiArPSBgUG9zdGVkOiAke3Bvc3RlZH1gO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgICAgIGlkOiBtYW5nYUlkLFxyXG4gICAgICAgICAgICAgICAgdGl0bGUsXHJcbiAgICAgICAgICAgICAgICBjb3ZlclVybCxcclxuICAgICAgICAgICAgICAgIGF1dGhvcjogYXJ0aXN0IHx8IHVwbG9hZGVyIHx8ICdVbmtub3duJyxcclxuICAgICAgICAgICAgICAgIGFydGlzdDogYXJ0aXN0IHx8ICdVbmtub3duJyxcclxuICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uOiBkZXNjcmlwdGlvbi50cmltKCksXHJcbiAgICAgICAgICAgICAgICBkZXRhaWxzOiBbXHJcbiAgICAgICAgICAgICAgICAgICAgeyBsYWJlbDogJ1BhZ2VzJywgdmFsdWU6IHBhZ2VzIH0sXHJcbiAgICAgICAgICAgICAgICAgICAgeyBsYWJlbDogJ0NhdGVnb3J5JywgdmFsdWU6IGNhdGVnb3J5IH0sXHJcbiAgICAgICAgICAgICAgICAgICAgeyBsYWJlbDogJ0xhbmd1YWdlJywgdmFsdWU6IGxhbmd1YWdlLmNoYXJBdCgwKS50b1VwcGVyQ2FzZSgpICsgbGFuZ3VhZ2Uuc2xpY2UoMSkgfSxcclxuICAgICAgICAgICAgICAgIF0sXHJcbiAgICAgICAgICAgICAgICBzdGF0dXM6ICdjb21wbGV0ZWQnLFxyXG4gICAgICAgICAgICAgICAgZ2VucmVzLFxyXG4gICAgICAgICAgICAgICAgdXJsLFxyXG4gICAgICAgICAgICB9O1xyXG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgY29uc29sZS5lcnJvcignW0UtSGVudGFpXSBnZXRNYW5nYURldGFpbHMgZmFpbGVkOicsIGUpO1xyXG4gICAgICAgICAgICB0aHJvdyBlO1xyXG4gICAgICAgIH1cclxuICAgIH0sXHJcblxyXG4gICAgYXN5bmMgZ2V0Q2hhcHRlckxpc3QobWFuZ2FJZCkge1xyXG4gICAgICAgIC8vIEUtSGVudGFpIGdhbGxlcmllcyBhcmUgc2luZ2xlIGNoYXB0ZXJzICh0aGUgd2hvbGUgZ2FsbGVyeSlcclxuICAgICAgICByZXR1cm4gW3tcclxuICAgICAgICAgICAgaWQ6IG1hbmdhSWQsXHJcbiAgICAgICAgICAgIHRpdGxlOiAnRnVsbCBHYWxsZXJ5JyxcclxuICAgICAgICAgICAgY2hhcHRlck51bWJlcjogMSxcclxuICAgICAgICAgICAgdXJsOiBgJHtCQVNFX1VSTH0vZy8ke21hbmdhSWR9L2AsXHJcbiAgICAgICAgfV07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldENoYXB0ZXJQYWdlcyhjaGFwdGVySWQpIHtcclxuICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAvLyBEaXJlY3Qgdmlld2VyIHBhZ2UgbWV0aG9kIC0gTVBWIHJlcXVpcmVzIHNpZ251cFxyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgW0UtSGVudGFpXSBGZXRjaGluZyBjaGFwdGVyIHBhZ2VzIGZvcjogJHtjaGFwdGVySWR9YCk7XHJcbiAgICAgICAgICAgIHJldHVybiBhd2FpdCBnZXRDaGFwdGVyUGFnZXNMZWdhY3koY2hhcHRlcklkKTtcclxuICAgICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoJ1tFLUhlbnRhaV0gZ2V0Q2hhcHRlclBhZ2VzIGZhaWxlZDonLCBlKTtcclxuICAgICAgICAgICAgdGhyb3cgZTtcclxuICAgICAgICB9XHJcbiAgICB9LFxyXG5cclxuICAgIC8qKlxyXG4gICAgICogU3RyZWFtaW5nIHZlcnNpb24gb2YgZ2V0Q2hhcHRlclBhZ2VzXHJcbiAgICAgKiBQaGFzZSAxOiBDb2xsZWN0IHZpZXdlciBVUkxzIGZyb20gZ2FsbGVyeSB0aHVtYm5haWxzIChmYXN0KVxyXG4gICAgICogUGhhc2UgMjogRmV0Y2ggaW1hZ2UgVVJMcyB1c2luZyBzZXJ2ZXJGZXRjaCBpbiBwYXJhbGxlbCAobm8gYnJvd3NlciBuZWVkZWQhKVxyXG4gICAgICovXHJcbiAgICBhc3luYyBnZXRDaGFwdGVyUGFnZXNTdHJlYW1pbmcoY2hhcHRlcklkKSB7XHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFtFLUhlbnRhaV0gW1N0cmVhbWluZ10gRmV0Y2hpbmcgY2hhcHRlciBwYWdlcyBmb3I6ICR7Y2hhcHRlcklkfWApO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgYmFzZUdhbGxlcnlVcmwgPSBgJHtCQVNFX1VSTH0vZy8ke2NoYXB0ZXJJZH0vYDtcclxuXHJcbiAgICAgICAgICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbiAgICAgICAgICAgIC8vIFBIQVNFIDE6IENvbGxlY3Qgdmlld2VyIFVSTHMgZnJvbSBnYWxsZXJ5IChwYXJhbGxlbCB3aXRoIHJhdGUgbGltaXRpbmcpXHJcbiAgICAgICAgICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbiAgICAgICAgICAgIGNvbnN0IGFsbFZpZXdlclVybHMgPSBbXTtcclxuXHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbRS1IZW50YWldIFtTdHJlYW1pbmddIFBoYXNlIDE6IEZldGNoaW5nIGZpcnN0IHBhZ2UgdG8gZ2V0IHRvdGFsLi4uYCk7XHJcblxyXG4gICAgICAgICAgICAvLyBIZWxwZXIgZnVuY3Rpb24gdG8gZXh0cmFjdCB2aWV3ZXIgVVJMcyBmcm9tIGdhbGxlcnkgSFRNTFxyXG4gICAgICAgICAgICBjb25zdCBleHRyYWN0Vmlld2VyVXJscyA9IChnYWxsZXJ5SHRtbCkgPT4ge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGdhbGxlcnlIdG1sKTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHVybHMgPSBbXTtcclxuICAgICAgICAgICAgICAgIGNvbnN0IHZpZXdlckxpbmtzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJ2RpdiNnZHQgYVtocmVmKj1cIi9zL1wiXScpO1xyXG4gICAgICAgICAgICAgICAgZm9yIChjb25zdCBsaW5rIG9mIHZpZXdlckxpbmtzKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgbGV0IGhyZWYgPSBsaW5rLmdldEF0dHJpYnV0ZSgnaHJlZicpO1xyXG4gICAgICAgICAgICAgICAgICAgIGlmIChocmVmKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIHVybHMucHVzaChocmVmLnN0YXJ0c1dpdGgoJ2h0dHAnKSA/IGhyZWYgOiBCQVNFX1VSTCArIGhyZWYpO1xyXG4gICAgICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIHJldHVybiB7IHVybHMsIGRvYyB9O1xyXG4gICAgICAgICAgICB9O1xyXG5cclxuICAgICAgICAgICAgLy8gSGVscGVyIGZ1bmN0aW9uIHRvIGdldCB0b3RhbCBwYWdlIGNvdW50IGZyb20gcGFnaW5hdGlvblxyXG4gICAgICAgICAgICBjb25zdCBnZXRUb3RhbFBhZ2VzID0gKGRvYykgPT4ge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcGFnaW5hdGlvbkxpbmtzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJ3RhYmxlLnB0dCB0ZCBhJyk7XHJcbiAgICAgICAgICAgICAgICBsZXQgbWF4UGFnZSA9IDA7XHJcbiAgICAgICAgICAgICAgICBmb3IgKGNvbnN0IGxpbmsgb2YgcGFnaW5hdGlvbkxpbmtzKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgY29uc3QgdGV4dCA9IGxpbmsudGV4dENvbnRlbnQ/LnRyaW0oKTtcclxuICAgICAgICAgICAgICAgICAgICBjb25zdCBwYWdlTnVtID0gcGFyc2VJbnQodGV4dCk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKCFpc05hTihwYWdlTnVtKSAmJiBwYWdlTnVtID4gbWF4UGFnZSkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBtYXhQYWdlID0gcGFnZU51bTtcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gbWF4UGFnZSB8fCAxO1xyXG4gICAgICAgICAgICB9O1xyXG5cclxuICAgICAgICAgICAgLy8gRmV0Y2ggZmlyc3QgcGFnZSB0byBnZXQgdG90YWwgcGFnZSBjb3VudFxyXG4gICAgICAgICAgICBjb25zdCBmaXJzdFJlc3BvbnNlID0gYXdhaXQgc2VydmVyRmV0Y2goYmFzZUdhbGxlcnlVcmwpO1xyXG4gICAgICAgICAgICBpZiAoIWZpcnN0UmVzcG9uc2Uub2spIHtcclxuICAgICAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoYFtFLUhlbnRhaV0gRmlyc3QgZ2FsbGVyeSBmZXRjaCBmYWlsZWQ6ICR7Zmlyc3RSZXNwb25zZS5zdGF0dXN9YCk7XHJcbiAgICAgICAgICAgICAgICBzZW5kU3RyZWFtaW5nUGFnZXMoW10sIHRydWUsIDApO1xyXG4gICAgICAgICAgICAgICAgcmV0dXJuO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBjb25zdCBmaXJzdEh0bWwgPSBhd2FpdCBmaXJzdFJlc3BvbnNlLnRleHQoKTtcclxuICAgICAgICAgICAgY29uc3QgeyB1cmxzOiBmaXJzdFVybHMsIGRvYzogZmlyc3REb2MgfSA9IGV4dHJhY3RWaWV3ZXJVcmxzKGZpcnN0SHRtbCk7XHJcbiAgICAgICAgICAgIGFsbFZpZXdlclVybHMucHVzaCguLi5maXJzdFVybHMpO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgdG90YWxQYWdlcyA9IGdldFRvdGFsUGFnZXMoZmlyc3REb2MpO1xyXG4gICAgICAgICAgICBjb25zb2xlLmxvZyhgW0UtSGVudGFpXSBbU3RyZWFtaW5nXSBGb3VuZCAke3RvdGFsUGFnZXN9IGdhbGxlcnkgcGFnZXMsIGZldGNoaW5nIGluIHBhcmFsbGVsLi4uYCk7XHJcblxyXG4gICAgICAgICAgICAvLyBDaGVjayBjYW5jZWxsYXRpb25cclxuICAgICAgICAgICAgaWYgKHR5cGVvZiBpc1N0cmVhbWluZ0NhbmNlbGxlZCA9PT0gJ2Z1bmN0aW9uJyAmJiBpc1N0cmVhbWluZ0NhbmNlbGxlZCgpKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zb2xlLmxvZygnW0UtSGVudGFpXSBbU3RyZWFtaW5nXSBDYW5jZWxsZWQnKTtcclxuICAgICAgICAgICAgICAgIHNlbmRTdHJlYW1pbmdQYWdlcyhbXSwgdHJ1ZSwgMCk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm47XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vIEZldGNoIHJlbWFpbmluZyBwYWdlcyBpbiBwYXJhbGxlbCBiYXRjaGVzIChyYXRlIGxpbWl0ZWQpXHJcbiAgICAgICAgICAgIGlmICh0b3RhbFBhZ2VzID4gMSkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcGFnZU51bWJlcnMgPSBbXTtcclxuICAgICAgICAgICAgICAgIGZvciAobGV0IGkgPSAxOyBpIDwgdG90YWxQYWdlczsgaSsrKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgcGFnZU51bWJlcnMucHVzaChpKTtcclxuICAgICAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgICAgICBjb25zdCBCQVRDSF9TSVpFID0gNTsgLy8gTGltaXQgY29uY3VycmVuY3kgdG8gYXZvaWQgcmF0ZSBsaW1pdGluZ1xyXG4gICAgICAgICAgICAgICAgY29uc3QgREVMQVlfTVMgPSA1MDA7IC8vIERlbGF5IGJldHdlZW4gYmF0Y2hlc1xyXG5cclxuICAgICAgICAgICAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgcGFnZU51bWJlcnMubGVuZ3RoOyBpICs9IEJBVENIX1NJWkUpIHtcclxuICAgICAgICAgICAgICAgICAgICAvLyBDaGVjayBjYW5jZWxsYXRpb25cclxuICAgICAgICAgICAgICAgICAgICBpZiAodHlwZW9mIGlzU3RyZWFtaW5nQ2FuY2VsbGVkID09PSAnZnVuY3Rpb24nICYmIGlzU3RyZWFtaW5nQ2FuY2VsbGVkKCkpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgY29uc29sZS5sb2coJ1tFLUhlbnRhaV0gW1N0cmVhbWluZ10gQ2FuY2VsbGVkJyk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIHNlbmRTdHJlYW1pbmdQYWdlcyhhbGxWaWV3ZXJVcmxzLCB0cnVlLCBhbGxWaWV3ZXJVcmxzLmxlbmd0aCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIHJldHVybjtcclxuICAgICAgICAgICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IGJhdGNoID0gcGFnZU51bWJlcnMuc2xpY2UoaSwgaSArIEJBVENIX1NJWkUpO1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IGJhdGNoUmVzdWx0cyA9IGF3YWl0IFByb21pc2UuYWxsKGJhdGNoLm1hcChhc3luYyAocGFnZU51bSkgPT4ge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICB0cnkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgY29uc3QgdXJsID0gYCR7YmFzZUdhbGxlcnlVcmx9P3A9JHtwYWdlTnVtfWA7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IHNlcnZlckZldGNoKHVybCk7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSByZXR1cm4gW107XHJcbiAgICAgICAgICAgICAgICAgICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICAgICAgcmV0dXJuIGV4dHJhY3RWaWV3ZXJVcmxzKGh0bWwpLnVybHM7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgICAgICAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoYFtFLUhlbnRhaV0gR2FsbGVyeSBwYWdlICR7cGFnZU51bX0gZXJyb3I6YCwgZS5tZXNzYWdlKTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgICAgIHJldHVybiBbXTtcclxuICAgICAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgICAgIH0pKTtcclxuXHJcbiAgICAgICAgICAgICAgICAgICAgZm9yIChjb25zdCB1cmxzIG9mIGJhdGNoUmVzdWx0cykge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBhbGxWaWV3ZXJVcmxzLnB1c2goLi4udXJscyk7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgICAgICAgICBjb25zb2xlLmxvZyhgW0UtSGVudGFpXSBbU3RyZWFtaW5nXSBGZXRjaGVkIHBhZ2VzICR7YmF0Y2hbMF19LSR7YmF0Y2hbYmF0Y2gubGVuZ3RoIC0gMV19ICh0b3RhbDogJHthbGxWaWV3ZXJVcmxzLmxlbmd0aH0gVVJMcylgKTtcclxuXHJcbiAgICAgICAgICAgICAgICAgICAgLy8gU2VuZCBwcm9ncmVzcyB1cGRhdGVcclxuICAgICAgICAgICAgICAgICAgICBzZW5kU3RyZWFtaW5nUGFnZXMoYWxsVmlld2VyVXJscywgZmFsc2UsIG51bGwpO1xyXG5cclxuICAgICAgICAgICAgICAgICAgICAvLyBXYWl0IGJlZm9yZSBuZXh0IGJhdGNoIChyYXRlIGxpbWl0aW5nKVxyXG4gICAgICAgICAgICAgICAgICAgIGlmIChpICsgQkFUQ0hfU0laRSA8IHBhZ2VOdW1iZXJzLmxlbmd0aCkge1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBhd2FpdCBuZXcgUHJvbWlzZShyID0+IHNldFRpbWVvdXQociwgREVMQVlfTVMpKTtcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbRS1IZW50YWldIFtTdHJlYW1pbmddIFBoYXNlIDEgY29tcGxldGU6ICR7YWxsVmlld2VyVXJscy5sZW5ndGh9IHZpZXdlciBVUkxzYCk7XHJcblxyXG4gICAgICAgICAgICBpZiAoYWxsVmlld2VyVXJscy5sZW5ndGggPT09IDApIHtcclxuICAgICAgICAgICAgICAgIHNlbmRTdHJlYW1pbmdQYWdlcyhbXSwgdHJ1ZSwgMCk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm47XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbiAgICAgICAgICAgIC8vIFBIQVNFIDI6IFJldHVybiB2aWV3ZXIgVVJMcyBkaXJlY3RseVxyXG4gICAgICAgICAgICAvLyBnZXRJbWFnZVVybCB3aWxsIHJlc29sdmUgdG8gaW1hZ2UgVVJMcyBvbi1kZW1hbmQgKGxhenkgcmVzb2x1dGlvbilcclxuICAgICAgICAgICAgLy8gVGhpcyBhdm9pZHMgZXhwaXJlZCBrZXlzdGFtcCBpc3N1ZXMhXHJcbiAgICAgICAgICAgIC8vID09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09XHJcbiAgICAgICAgICAgIHNlbmRTdHJlYW1pbmdQYWdlcyhhbGxWaWV3ZXJVcmxzLCB0cnVlLCBhbGxWaWV3ZXJVcmxzLmxlbmd0aCk7XHJcbiAgICAgICAgICAgIGNvbnNvbGUubG9nKGBbRS1IZW50YWldIFtTdHJlYW1pbmddIENvbXBsZXRlOiAke2FsbFZpZXdlclVybHMubGVuZ3RofSB2aWV3ZXIgVVJMcyAobGF6eSByZXNvbHV0aW9uKWApO1xyXG5cclxuICAgICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoJ1tFLUhlbnRhaV0gW1N0cmVhbWluZ10gRXJyb3I6JywgZSk7XHJcbiAgICAgICAgICAgIHNlbmRTdHJlYW1pbmdQYWdlcyhbXSwgdHJ1ZSwgbnVsbCk7XHJcbiAgICAgICAgfVxyXG4gICAgfSxcclxuXHJcbiAgICAvKipcclxuICAgICAqIExhenkgaW1hZ2UgVVJMIHJlc29sdXRpb24gLSBsaWtlIFRhY2hpeW9taSdzIGltYWdlVXJsUGFyc2VcclxuICAgICAqIENhbGxlZCB3aGVuIGEgcGFnZSBuZWVkcyB0byBiZSBkaXNwbGF5ZWRcclxuICAgICAqIEBwYXJhbSBwYWdlVXJsIC0gVGhlIHZpZXdlciBwYWdlIFVSTCAoZnJvbSBnZXRDaGFwdGVyUGFnZXMpXHJcbiAgICAgKiBAcmV0dXJucyBUaGUgYWN0dWFsIGltYWdlIFVSTFxyXG4gICAgICovXHJcbiAgICBhc3luYyBnZXRJbWFnZVVybChwYWdlVXJsKSB7XHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFtFLUhlbnRhaV0gZ2V0SW1hZ2VVcmw6ICR7cGFnZVVybH1gKTtcclxuXHJcbiAgICAgICAgICAgIC8vIElmIGl0J3MgYWxyZWFkeSBhIGRpcmVjdCBpbWFnZSBVUkwsIHJldHVybiBhcy1pc1xyXG4gICAgICAgICAgICBpZiAocGFnZVVybC5pbmNsdWRlcygnL2gvJykgfHwgcGFnZVVybC5tYXRjaCgvXFwuKGpwZ3xqcGVnfHBuZ3xnaWZ8d2VicCkkL2kpKSB7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gcGFnZVVybDtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgLy8gRmV0Y2ggdGhlIHZpZXdlciBwYWdlIHRvIGV4dHJhY3QgaW1hZ2UgVVJMXHJcbiAgICAgICAgICAgIGNvbnN0IHJlc3BvbnNlID0gYXdhaXQgc2VydmVyRmV0Y2gocGFnZVVybCk7XHJcbiAgICAgICAgICAgIGlmICghcmVzcG9uc2Uub2spIHtcclxuICAgICAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgRmFpbGVkIHRvIGxvYWQgdmlld2VyIHBhZ2U6ICR7cmVzcG9uc2Uuc3RhdHVzfWApO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBpbWdFbCA9IGRvYy5xdWVyeVNlbGVjdG9yKCdpbWcjaW1nJyk7XHJcbiAgICAgICAgICAgIGNvbnN0IGltZ1NyYyA9IGltZ0VsPy5nZXRBdHRyaWJ1dGUoJ3NyYycpO1xyXG5cclxuICAgICAgICAgICAgaWYgKCFpbWdTcmMpIHtcclxuICAgICAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcignSW1hZ2UgZWxlbWVudCBub3QgZm91bmQnKTtcclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgY29uc29sZS5sb2coYFtFLUhlbnRhaV0gUmVzb2x2ZWQ6ICR7aW1nU3JjfWApO1xyXG4gICAgICAgICAgICByZXR1cm4gaW1nU3JjO1xyXG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgY29uc29sZS5lcnJvcignW0UtSGVudGFpXSBnZXRJbWFnZVVybCBmYWlsZWQ6JywgZSk7XHJcbiAgICAgICAgICAgIHRocm93IGU7XHJcbiAgICAgICAgfVxyXG4gICAgfSxcclxufTtcclxuIl0sCiAgIm1hcHBpbmdzIjogIjtBQU1BLElBQU0sV0FBVztBQUdqQixJQUFNLFFBQVEsQ0FBQyxPQUFPLElBQUksUUFBUSxhQUFXLFdBQVcsU0FBUyxFQUFFLENBQUM7QUFFcEUsSUFBSSxrQkFBa0I7QUFDdEIsSUFBTSx1QkFBdUI7QUFHN0IsSUFBTSxvQkFBb0I7QUFBQSxFQUN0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
