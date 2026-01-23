// sources/asuracomic/source.js
var BASE_URL = "https://asuracomic.net";
var delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var lastRequestTime = 0;
var MIN_REQUEST_INTERVAL = 500;
async function fetchPage(url, retries = 2) {
  const now = Date.now();
  const timeSinceLast = now - lastRequestTime;
  if (timeSinceLast < MIN_REQUEST_INTERVAL) {
    await delay(MIN_REQUEST_INTERVAL - timeSinceLast);
  }
  lastRequestTime = Date.now();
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
        await delay(2e3 + Math.random() * 1e3);
        return fetchPage(url, retries - 1);
      }
      throw new Error("HTTP 429: Too Many Requests");
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText} fetching ${url}`);
    }
    return response.text();
  } catch (error) {
    if (error.cause && (error.cause.code === "ECONNRESET" || error.cause.code === "ETIMEDOUT")) {
      if (retries > 0) {
        await delay(1e3);
        return fetchPage(url, retries - 1);
      }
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
function parseMangaList(doc) {
  const items = [];
  const seenIds = /* @__PURE__ */ new Set();
  const mangaLinks = doc.querySelectorAll('a[href*="series/"]');
  for (const link of mangaLinks) {
    try {
      const href = link.getAttribute("href") || "";
      const match = href.match(/series\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i);
      if (!match)
        continue;
      const id = match[1];
      if (seenIds.has(id))
        continue;
      const img = link.querySelector("img");
      if (!img)
        continue;
      let coverUrl = img.getAttribute("src") || img.getAttribute("data-src") || "";
      if (!coverUrl)
        continue;
      if (coverUrl.startsWith("//"))
        coverUrl = "https:" + coverUrl;
      else if (!coverUrl.startsWith("http"))
        coverUrl = BASE_URL + (coverUrl.startsWith("/") ? "" : "/") + coverUrl;
      const spans = link.querySelectorAll("span");
      let title = "";
      for (const span of spans) {
        const className = span.className || "";
        if (className.includes("font-bold") && className.includes("block")) {
          title = span.textContent?.trim() || "";
          break;
        }
      }
      if (!title) {
        const titleSpan = link.querySelector('span[class*="font-bold"]');
        if (titleSpan) {
          title = titleSpan.textContent?.trim() || "";
        }
      }
      if (!title || title.length < 2)
        continue;
      if (title.toLowerCase().match(/^(home|bookmarks|comics|login|recruitment|popular)$/))
        continue;
      seenIds.add(id);
      items.push({
        id,
        title,
        coverUrl,
        url: href.startsWith("http") ? href : BASE_URL + (href.startsWith("/") ? "" : "/") + href
      });
    } catch (e) {
      console.error("Error parsing manga item:", e);
    }
  }
  return items;
}
function parseLatestManga(doc) {
  const items = [];
  const seenIds = /* @__PURE__ */ new Set();
  const itemGrids = doc.querySelectorAll("div.grid");
  for (const grid of itemGrids) {
    try {
      const imgLink = grid.querySelector('a[href*="/series/"] img') ? grid.querySelector('a[href*="/series/"]') : null;
      if (!imgLink)
        continue;
      const seriesLinks = grid.querySelectorAll('a[href*="/series/"]');
      let titleLink = null;
      for (const link of seriesLinks) {
        if (link !== imgLink && link.textContent.trim().length > 0) {
          titleLink = link;
          break;
        }
      }
      if (!titleLink)
        continue;
      const href = titleLink.getAttribute("href") || "";
      const match = href.match(/\/series\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i);
      if (!match)
        continue;
      const id = match[1];
      if (seenIds.has(id))
        continue;
      const title = titleLink.textContent.trim();
      if (!title)
        continue;
      const img = imgLink.querySelector("img");
      let coverUrl = img ? img.getAttribute("src") || img.getAttribute("data-src") || "" : "";
      if (coverUrl.startsWith("//"))
        coverUrl = "https:" + coverUrl;
      else if (coverUrl && !coverUrl.startsWith("http"))
        coverUrl = BASE_URL + (coverUrl.startsWith("/") ? "" : "/") + coverUrl;
      seenIds.add(id);
      items.push({
        id,
        title,
        coverUrl,
        url: href.startsWith("http") ? href : BASE_URL + (href.startsWith("/") ? "" : "/") + href
      });
    } catch (e) {
      console.error("Error parsing latest manga item:", e);
    }
  }
  return items;
}
function hasNextPage(doc, currentPage) {
  const nextLinks = doc.querySelectorAll('a[href*="page="]');
  for (const link of nextLinks) {
    const href = link.getAttribute("href") || "";
    const match = href.match(/page=(\d+)/);
    if (match && parseInt(match[1]) > currentPage) {
      return true;
    }
  }
  const buttons = Array.from(doc.querySelectorAll("a, button"));
  for (const btn of buttons) {
    const text = btn.textContent?.trim().toLowerCase() || "";
    if (text === "next" || text.includes("\xBB") || text.includes("next")) {
      if (btn.disabled)
        return false;
      const style = btn.getAttribute("style") || "";
      const className = btn.getAttribute("class") || "";
      if (style.includes("display:none") || style.includes("display: none"))
        return false;
      if (style.includes("pointer-events:none") || style.includes("pointer-events: none"))
        return false;
      if (className.includes("disabled") || className.includes("opacity-50"))
        return false;
      return true;
    }
  }
  const homepageNext = doc.querySelector(`a[href="/page/${currentPage + 1}"]`);
  if (homepageNext)
    return true;
  return false;
}
function extractPagesViaRegexClustering(html) {
  const regex = /https?:\\?\/?\\?\/?[^"'\s\\]+\.(?:webp|jpg|png|jpeg)/gi;
  const matches = html.match(regex) || [];
  const items = [];
  const seen = /* @__PURE__ */ new Set();
  matches.forEach((m) => {
    let src = m.replace(/\\/g, "");
    if (src.startsWith("//"))
      src = "https:" + src;
    if (!src.startsWith("http"))
      return;
    if (!src.includes("gg.asuracomic.net") && !src.includes("storage"))
      return;
    if (src.includes("logo") || src.includes("avatar") || src.includes("icon") || src.includes("banner"))
      return;
    if (seen.has(src))
      return;
    seen.add(src);
    const idMatch = src.match(/\/media\/(\d+)\//);
    const mediaId = idMatch ? parseInt(idMatch[1], 10) : 0;
    if (mediaId === 0)
      return;
    let filename = src.split("/").pop().split(".")[0];
    filename = filename.replace(/-optimized$/, "").replace(/_result-optimized$/, "");
    const pageNumMatch = filename.match(/^(\d+)/);
    const pageNum = pageNumMatch ? parseInt(pageNumMatch[1], 10) : null;
    items.push({ src, mediaId, pageNum });
  });
  if (items.length === 0)
    return [];
  const pagesWithNumericFilename = items.filter((item) => item.pageNum !== null);
  if (pagesWithNumericFilename.length >= 5) {
    pagesWithNumericFilename.sort((a, b) => a.mediaId - b.mediaId);
    const clusters2 = [];
    let currentCluster2 = [pagesWithNumericFilename[0]];
    const RELAXED_GAP = 100;
    for (let i = 1; i < pagesWithNumericFilename.length; i++) {
      const prev = pagesWithNumericFilename[i - 1];
      const curr = pagesWithNumericFilename[i];
      if (curr.mediaId - prev.mediaId <= RELAXED_GAP) {
        currentCluster2.push(curr);
      } else {
        clusters2.push(currentCluster2);
        currentCluster2 = [curr];
      }
    }
    clusters2.push(currentCluster2);
    let bestCluster = clusters2[0];
    let bestUniquePages = new Set(clusters2[0].map((p) => p.pageNum)).size;
    for (const cluster of clusters2) {
      const uniquePages2 = new Set(cluster.map((p) => p.pageNum)).size;
      if (uniquePages2 > bestUniquePages) {
        bestCluster = cluster;
        bestUniquePages = uniquePages2;
      }
    }
    bestCluster.sort((a, b) => a.pageNum - b.pageNum);
    const seenPageNums = /* @__PURE__ */ new Set();
    const uniquePages = [];
    for (const page of bestCluster) {
      if (!seenPageNums.has(page.pageNum)) {
        seenPageNums.add(page.pageNum);
        uniquePages.push(page);
      }
    }
    return uniquePages.map((p) => p.src);
  }
  items.sort((a, b) => a.mediaId - b.mediaId);
  const clusters = [];
  let currentCluster = [items[0]];
  const GAP_TOLERANCE = 1;
  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1];
    const curr = items[i];
    if (curr.mediaId - prev.mediaId <= GAP_TOLERANCE) {
      currentCluster.push(curr);
    } else {
      clusters.push(currentCluster);
      currentCluster = [curr];
    }
  }
  clusters.push(currentCluster);
  let mainCluster = clusters[0];
  for (const cluster of clusters) {
    if (cluster.length > mainCluster.length) {
      mainCluster = cluster;
    }
  }
  const useNumericSort = mainCluster.every((item) => item.pageNum !== null);
  if (useNumericSort) {
    mainCluster.sort((a, b) => a.pageNum - b.pageNum);
  } else {
    mainCluster.sort((a, b) => a.mediaId - b.mediaId);
  }
  return mainCluster.map((p) => p.src);
}
function extractPagesViaDom(html) {
  const doc = parseHTMLDoc(html);
  const pages = [];
  const allImages = doc.querySelectorAll("img");
  for (const img of allImages) {
    const alt = img.getAttribute("alt") || "";
    const pageMatch = alt.match(/chapter\s+page\s+(\d+)/i);
    if (pageMatch) {
      const pageNum = parseInt(pageMatch[1], 10);
      let src = img.getAttribute("src") || img.getAttribute("data-src") || "";
      if (!src)
        continue;
      if (src.startsWith("//"))
        src = "https:" + src;
      else if (!src.startsWith("http"))
        src = BASE_URL + (src.startsWith("/") ? "" : "/") + src;
      if (!src.includes("gg.asuracomic.net") && !src.includes("storage"))
        continue;
      pages.push({ src, pageNum });
    }
  }
  pages.sort((a, b) => a.pageNum - b.pageNum);
  return pages.map((p) => p.src);
}
function extractPagesFromNextJSPayload(html) {
  const orderUrlPattern = /\\?"order\\?"\s*:\s*(\d+)\s*,\s*\\?"url\\?"\s*:\s*\\?"(https?:[^"]+)\\?"/g;
  const pagesWithOrder = [];
  let match;
  while ((match = orderUrlPattern.exec(html)) !== null) {
    const order = parseInt(match[1], 10);
    let url = match[2];
    url = url.replace(/\\\\/g, "").replace(/\\u002F/g, "/").replace(/\\\//g, "/");
    if (url.includes("gg.asuracomic.net") && url.includes("/storage/media/")) {
      url = url.replace(/\\+$/, "");
      pagesWithOrder.push({ order, url });
    }
  }
  if (pagesWithOrder.length > 0) {
    pagesWithOrder.sort((a, b) => a.order - b.order);
    return pagesWithOrder.map((p) => p.url);
  }
  const pagesArrayMatch = html.match(/\\?"pages\\?"\s*:\s*\[([\s\S]*?)\](?=\s*[,}\]])/);
  if (pagesArrayMatch) {
    const pagesContent = pagesArrayMatch[1];
    const urlPattern = /\\?"url\\?"\s*:\s*\\?"(https?:\/\/gg\.asuracomic\.net[^"]+)\\?"/g;
    const urls = [];
    while ((match = urlPattern.exec(pagesContent)) !== null) {
      let url = match[1];
      url = url.replace(/\\/ / g, "/").replace(/\\u002F/g, "/");
      if (url.includes("gg.asuracomic.net")) {
        url = url.replace(/\\+$/, "");
        urls.push(url);
      }
    }
    if (urls.length > 0) {
      return urls;
    }
  }
  const cdnPattern = /https?:\\?\/\\?\/gg\.asuracomic\.net\\?\/storage\\?\/media\\?\/\d+\\?\/conversions\\?\/[^"'\s\\]+optimized\.webp/g;
  const cdnUrls = [];
  while ((match = cdnPattern.exec(html)) !== null) {
    let url = match[0].replace(/\\\\/g, "").replace(/\\u002F/g, "/").replace(/\\\//g, "/");
    if (!cdnUrls.includes(url)) {
      cdnUrls.push(url);
    }
  }
  if (cdnUrls.length > 0) {
    const pageUrls = cdnUrls.filter((url) => {
      const escapedUrl = url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const contextPattern = new RegExp(`"order"\\s*:\\s*\\d+[^}]*${escapedUrl.substring(0, 50)}`);
      return contextPattern.test(html);
    });
    if (pageUrls.length > 0) {
      return pageUrls;
    }
  }
  return [];
}
module.exports = {
  async normalizeTachiURL(rawId, title) {
    if (!title)
      return rawId;
    try {
      const results = await window.__EXTENSION_EXPORTS__.searchManga(title, 1);
      if (results && results.manga && results.manga.length > 0) {
        const resolvedId = results.manga[0].id;
        return resolvedId;
      } else {
        return `[NO-RESULTS]${rawId}`;
      }
    } catch (e) {
      return `[ERROR-${e.message.substring(0, 30)}]${rawId}`;
    }
    return rawId;
  },
  getTachiyomiSourceNames() {
    return [
      "AsuraScans",
      "Asura Scans",
      "AsuraComic",
      "asurascans"
    ];
  },
  getImageHeaders() {
    return {
      "Referer": BASE_URL + "/"
    };
  },
  async getPopularManga(page) {
    const url = `${BASE_URL}/series?page=${page}&order=popular`;
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);
    return {
      manga: parseMangaList(doc),
      hasNextPage: hasNextPage(doc, page)
    };
  },
  async getLatestManga(page) {
    const url = page === 1 ? `${BASE_URL}/` : `${BASE_URL}/page/${page}`;
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);
    return {
      manga: parseLatestManga(doc),
      hasNextPage: hasNextPage(doc, page)
    };
  },
  async searchManga(query, page) {
    const url = `${BASE_URL}/series?page=${page}&name=${encodeURIComponent(query)}`;
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);
    return {
      manga: parseMangaList(doc),
      hasNextPage: hasNextPage(doc, page)
    };
  },
  async getMangaDetails(mangaId) {
    let url = `${BASE_URL}/series/${mangaId}`;
    if (mangaId.startsWith("http")) {
      url = mangaId;
    } else if (mangaId.startsWith("/")) {
      const slug = mangaId.split("/").filter(Boolean).pop();
      url = `${BASE_URL}/series/${slug}`;
    }
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);
    let title = "";
    const titleEl = doc.querySelector("span.text-xl.font-bold");
    if (titleEl) {
      title = titleEl.textContent?.trim() || "";
    }
    if (!title) {
      const ogTitle = doc.querySelector('meta[property="og:title"]');
      const ogContent = ogTitle?.getAttribute("content") || "";
      title = ogContent.replace(/ - Asura Scans$/i, "").trim() || mangaId;
    }
    let coverUrl = "";
    const posterImg = doc.querySelector('img[alt="poster"]');
    if (posterImg) {
      coverUrl = posterImg.getAttribute("src") || posterImg.getAttribute("data-src") || "";
    }
    if (!coverUrl) {
      const ogImage = doc.querySelector('meta[property="og:image"]');
      coverUrl = ogImage?.getAttribute("content") || "";
    }
    if (!coverUrl) {
      const img = doc.querySelector('img[src*="storage"]');
      coverUrl = img?.getAttribute("src") || "";
    }
    if (coverUrl.startsWith("//"))
      coverUrl = "https:" + coverUrl;
    else if (coverUrl && !coverUrl.startsWith("http"))
      coverUrl = BASE_URL + (coverUrl.startsWith("/") ? "" : "/") + coverUrl;
    let description = "";
    const headers = doc.querySelectorAll("h3");
    for (const h of headers) {
      if (h.textContent?.toLowerCase().includes("synopsis")) {
        const parent = h.parentElement;
        if (parent) {
          const p = parent.querySelector("p");
          if (p) {
            description = p.textContent?.trim() || "";
            break;
          }
        }
        let next = h.nextElementSibling;
        while (next && next.tagName !== "H3") {
          const text = next.textContent?.trim();
          if (text && text.length > 20 && !text.toLowerCase().includes("keywords")) {
            description = text;
            break;
          }
          next = next.nextElementSibling;
        }
        break;
      }
    }
    if (!description) {
      const metaDesc = doc.querySelector('meta[name="description"]');
      description = metaDesc?.getAttribute("content") || "";
    }
    description = description.trim();
    const genres = [];
    const genreButtons = doc.querySelectorAll("button");
    for (const btn of genreButtons) {
      const genre = btn.textContent?.trim();
      if (genre && genre.length > 1 && genre.length < 30 && !genre.toLowerCase().includes("start") && !genre.toLowerCase().includes("add") && !genre.toLowerCase().includes("chapter") && !genres.includes(genre)) {
        genres.push(genre);
      }
    }
    let status = "unknown";
    const statusLabel = Array.from(doc.querySelectorAll("h3")).find((el) => el.textContent?.trim() === "Status");
    if (statusLabel && statusLabel.nextElementSibling) {
      status = statusLabel.nextElementSibling.textContent?.trim().toLowerCase() || "unknown";
    } else {
      const statusMatch = html.match(/>\s*(Ongoing|Completed|Hiatus|Dropped)\s*</i);
      if (statusMatch)
        status = statusMatch[1].toLowerCase();
    }
    let author = "";
    const authorLabel = Array.from(doc.querySelectorAll("h3")).find((el) => el.textContent?.trim() === "Author");
    if (authorLabel && authorLabel.nextElementSibling) {
      author = authorLabel.nextElementSibling.textContent?.trim() || "";
    } else {
      const authorMatch = html.match(/Author[:\s]+([^<\n]+)/i);
      if (authorMatch)
        author = authorMatch[1].trim();
    }
    return {
      id: mangaId,
      title,
      coverUrl,
      author: author || "Unknown",
      artist: author || "Unknown",
      description,
      status,
      genres,
      url
    };
  },
  async getChapterList(mangaId) {
    let url = `${BASE_URL}/series/${mangaId}`;
    if (mangaId.startsWith("http")) {
      url = mangaId;
    } else if (mangaId.startsWith("/")) {
      const slug = mangaId.split("/").filter(Boolean).pop();
      url = `${BASE_URL}/series/${slug}`;
    }
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);
    const chapters = [];
    const seenChapters = /* @__PURE__ */ new Set();
    const chapterLinks = doc.querySelectorAll('a[href*="/chapter/"]');
    for (const link of chapterLinks) {
      const href = link.getAttribute("href") || "";
      const chapterMatch = href.match(/\/chapter\/(\d+(?:\.\d+)?)/i);
      if (!chapterMatch)
        continue;
      const chapterNum = chapterMatch[1];
      const chapterNumber = parseFloat(chapterNum);
      if (seenChapters.has(chapterNumber))
        continue;
      seenChapters.add(chapterNumber);
      const chapterId = `${mangaId}/chapter/${chapterNum}`;
      let title = link.textContent?.trim() || `Chapter ${chapterNumber}`;
      title = title.replace(/\s+/g, " ").trim();
      title = title.replace(/^(New|First)\s*Chapter\s*/i, "");
      title = title.replace(/\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?,?\s*\d{4}\s*$/i, "");
      title = title.trim();
      let uploadDate;
      const parent = link.closest("div, a");
      if (parent) {
        const dateText = parent.textContent || "";
        const dateMatch = dateText.match(/(\w+ \d+(?:st|nd|rd|th)?,? \d{4})/i);
        if (dateMatch)
          uploadDate = Date.parse(dateMatch[1]);
      }
      const chapterUrl = `${BASE_URL}/series/${mangaId}/chapter/${chapterNum}`;
      chapters.push({
        id: chapterId,
        title: title.includes("Chapter") ? title : `Chapter ${chapterNumber}`,
        chapterNumber,
        url: chapterUrl,
        uploadDate: isNaN(uploadDate) ? void 0 : uploadDate
      });
    }
    chapters.sort((a, b) => b.chapterNumber - a.chapterNumber);
    return chapters;
  },
  async getChapterPages(chapterId) {
    const url = `${BASE_URL}/series/${chapterId}`;
    let html;
    try {
      if (typeof browserFetch === "function") {
        const response = await browserFetch(url);
        html = await response.text();
      } else {
        html = await fetchPage(url);
      }
    } catch (e) {
      html = await fetchPage(url);
    }
    const domResult = extractPagesViaDom(html);
    if (domResult.length > 0) {
      return domResult;
    }
    const nextJSResult = extractPagesFromNextJSPayload(html);
    if (nextJSResult.length > 0) {
      return nextJSResult;
    }
    const regexResult = extractPagesViaRegexClustering(html);
    return regexResult;
  },
  getImageHeaders() {
    return {
      "Referer": BASE_URL + "/",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    };
  }
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vc291cmNlcy9hc3VyYWNvbWljL3NvdXJjZS5qcyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiY29uc3QgQkFTRV9VUkwgPSAnaHR0cHM6Ly9hc3VyYWNvbWljLm5ldCc7XHJcblxyXG5jb25zdCBkZWxheSA9IChtcykgPT4gbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIG1zKSk7XHJcblxyXG5sZXQgbGFzdFJlcXVlc3RUaW1lID0gMDtcclxuY29uc3QgTUlOX1JFUVVFU1RfSU5URVJWQUwgPSA1MDA7XHJcblxyXG5hc3luYyBmdW5jdGlvbiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzID0gMikge1xyXG4gICAgY29uc3Qgbm93ID0gRGF0ZS5ub3coKTtcclxuICAgIGNvbnN0IHRpbWVTaW5jZUxhc3QgPSBub3cgLSBsYXN0UmVxdWVzdFRpbWU7XHJcbiAgICBpZiAodGltZVNpbmNlTGFzdCA8IE1JTl9SRVFVRVNUX0lOVEVSVkFMKSB7XHJcbiAgICAgICAgYXdhaXQgZGVsYXkoTUlOX1JFUVVFU1RfSU5URVJWQUwgLSB0aW1lU2luY2VMYXN0KTtcclxuICAgIH1cclxuICAgIGxhc3RSZXF1ZXN0VGltZSA9IERhdGUubm93KCk7XHJcblxyXG4gICAgdHJ5IHtcclxuICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGZldGNoKHVybCwge1xyXG4gICAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgICAgICAnVXNlci1BZ2VudCc6ICdNb3ppbGxhLzUuMCAoV2luZG93cyBOVCAxMC4wOyBXaW42NDsgeDY0KSBBcHBsZVdlYktpdC81MzcuMzYgKEtIVE1MLCBsaWtlIEdlY2tvKSBDaHJvbWUvMTIwLjAuMC4wIFNhZmFyaS81MzcuMzYnLFxyXG4gICAgICAgICAgICAgICAgJ0FjY2VwdCc6ICd0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLGFwcGxpY2F0aW9uL3htbDtxPTAuOSxpbWFnZS93ZWJwLCovKjtxPTAuOCcsXHJcbiAgICAgICAgICAgICAgICAnQWNjZXB0LUxhbmd1YWdlJzogJ2VuLVVTLGVuO3E9MC41JyxcclxuICAgICAgICAgICAgICAgICdSZWZlcmVyJzogQkFTRV9VUkwgKyAnLycsXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgfSk7XHJcblxyXG4gICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDQyOSkge1xyXG4gICAgICAgICAgICBpZiAocmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDIwMDAgKyBNYXRoLnJhbmRvbSgpICogMTAwMCk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyAtIDEpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcignSFRUUCA0Mjk6IFRvbyBNYW55IFJlcXVlc3RzJyk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XHJcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c306ICR7cmVzcG9uc2Uuc3RhdHVzVGV4dH0gZmV0Y2hpbmcgJHt1cmx9YCk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICByZXR1cm4gcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgICAgICBpZiAoZXJyb3IuY2F1c2UgJiYgKGVycm9yLmNhdXNlLmNvZGUgPT09ICdFQ09OTlJFU0VUJyB8fCBlcnJvci5jYXVzZS5jb2RlID09PSAnRVRJTUVET1VUJykpIHtcclxuICAgICAgICAgICAgaWYgKHJldHJpZXMgPiAwKSB7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSgxMDAwKTtcclxuICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICB9XHJcbiAgICAgICAgdGhyb3cgZXJyb3I7XHJcbiAgICB9XHJcbn1cclxuXHJcbmZ1bmN0aW9uIHBhcnNlSFRNTERvYyhodG1sKSB7XHJcbiAgICBjb25zdCBnbG9iYWxQYXJzZUhUTUwgPSB0eXBlb2YgcGFyc2VIVE1MICE9PSAndW5kZWZpbmVkJyA/IHBhcnNlSFRNTCA6IG51bGw7XHJcbiAgICBpZiAoZ2xvYmFsUGFyc2VIVE1MKSB7XHJcbiAgICAgICAgcmV0dXJuIGdsb2JhbFBhcnNlSFRNTChodG1sKTtcclxuICAgIH1cclxuICAgIGNvbnN0IHBhcnNlciA9IG5ldyBET01QYXJzZXIoKTtcclxuICAgIHJldHVybiBwYXJzZXIucGFyc2VGcm9tU3RyaW5nKGh0bWwsICd0ZXh0L2h0bWwnKTtcclxufVxyXG5cclxuZnVuY3Rpb24gcGFyc2VNYW5nYUxpc3QoZG9jKSB7XHJcbiAgICBjb25zdCBpdGVtcyA9IFtdO1xyXG4gICAgY29uc3Qgc2VlbklkcyA9IG5ldyBTZXQoKTtcclxuICAgIGNvbnN0IG1hbmdhTGlua3MgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnYVtocmVmKj1cInNlcmllcy9cIl0nKTtcclxuXHJcbiAgICBmb3IgKGNvbnN0IGxpbmsgb2YgbWFuZ2FMaW5rcykge1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGhyZWYgPSBsaW5rLmdldEF0dHJpYnV0ZSgnaHJlZicpIHx8ICcnO1xyXG4gICAgICAgICAgICBjb25zdCBtYXRjaCA9IGhyZWYubWF0Y2goL3Nlcmllc1xcLyhbYS16MC05XVthLXowLTktXSpbYS16MC05XSkkL2kpO1xyXG4gICAgICAgICAgICBpZiAoIW1hdGNoKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGlkID0gbWF0Y2hbMV07XHJcbiAgICAgICAgICAgIGlmIChzZWVuSWRzLmhhcyhpZCkpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgaW1nID0gbGluay5xdWVyeVNlbGVjdG9yKCdpbWcnKTtcclxuICAgICAgICAgICAgaWYgKCFpbWcpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gaW1nLmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgaW1nLmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCAnJztcclxuICAgICAgICAgICAgaWYgKCFjb3ZlclVybCkgY29udGludWU7XHJcbiAgICAgICAgICAgIGlmIChjb3ZlclVybC5zdGFydHNXaXRoKCcvLycpKSBjb3ZlclVybCA9ICdodHRwczonICsgY292ZXJVcmw7XHJcbiAgICAgICAgICAgIGVsc2UgaWYgKCFjb3ZlclVybC5zdGFydHNXaXRoKCdodHRwJykpIGNvdmVyVXJsID0gQkFTRV9VUkwgKyAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLycpID8gJycgOiAnLycpICsgY292ZXJVcmw7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBzcGFucyA9IGxpbmsucXVlcnlTZWxlY3RvckFsbCgnc3BhbicpO1xyXG4gICAgICAgICAgICBsZXQgdGl0bGUgPSAnJztcclxuXHJcbiAgICAgICAgICAgIGZvciAoY29uc3Qgc3BhbiBvZiBzcGFucykge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgY2xhc3NOYW1lID0gc3Bhbi5jbGFzc05hbWUgfHwgJyc7XHJcbiAgICAgICAgICAgICAgICBpZiAoY2xhc3NOYW1lLmluY2x1ZGVzKCdmb250LWJvbGQnKSAmJiBjbGFzc05hbWUuaW5jbHVkZXMoJ2Jsb2NrJykpIHtcclxuICAgICAgICAgICAgICAgICAgICB0aXRsZSA9IHNwYW4udGV4dENvbnRlbnQ/LnRyaW0oKSB8fCAnJztcclxuICAgICAgICAgICAgICAgICAgICBicmVhaztcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgaWYgKCF0aXRsZSkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgdGl0bGVTcGFuID0gbGluay5xdWVyeVNlbGVjdG9yKCdzcGFuW2NsYXNzKj1cImZvbnQtYm9sZFwiXScpO1xyXG4gICAgICAgICAgICAgICAgaWYgKHRpdGxlU3Bhbikge1xyXG4gICAgICAgICAgICAgICAgICAgIHRpdGxlID0gdGl0bGVTcGFuLnRleHRDb250ZW50Py50cmltKCkgfHwgJyc7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGlmICghdGl0bGUgfHwgdGl0bGUubGVuZ3RoIDwgMikgY29udGludWU7XHJcbiAgICAgICAgICAgIGlmICh0aXRsZS50b0xvd2VyQ2FzZSgpLm1hdGNoKC9eKGhvbWV8Ym9va21hcmtzfGNvbWljc3xsb2dpbnxyZWNydWl0bWVudHxwb3B1bGFyKSQvKSkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBzZWVuSWRzLmFkZChpZCk7XHJcblxyXG4gICAgICAgICAgICBpdGVtcy5wdXNoKHtcclxuICAgICAgICAgICAgICAgIGlkLFxyXG4gICAgICAgICAgICAgICAgdGl0bGUsXHJcbiAgICAgICAgICAgICAgICBjb3ZlclVybCxcclxuICAgICAgICAgICAgICAgIHVybDogaHJlZi5zdGFydHNXaXRoKCdodHRwJykgPyBocmVmIDogQkFTRV9VUkwgKyAoaHJlZi5zdGFydHNXaXRoKCcvJykgPyAnJyA6ICcvJykgKyBocmVmLFxyXG4gICAgICAgICAgICB9KTtcclxuICAgICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoJ0Vycm9yIHBhcnNpbmcgbWFuZ2EgaXRlbTonLCBlKTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgcmV0dXJuIGl0ZW1zO1xyXG59XHJcblxyXG5mdW5jdGlvbiBwYXJzZUxhdGVzdE1hbmdhKGRvYykge1xyXG4gICAgY29uc3QgaXRlbXMgPSBbXTtcclxuICAgIGNvbnN0IHNlZW5JZHMgPSBuZXcgU2V0KCk7XHJcbiAgICBjb25zdCBpdGVtR3JpZHMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnZGl2LmdyaWQnKTtcclxuXHJcbiAgICBmb3IgKGNvbnN0IGdyaWQgb2YgaXRlbUdyaWRzKSB7XHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgaW1nTGluayA9IGdyaWQucXVlcnlTZWxlY3RvcignYVtocmVmKj1cIi9zZXJpZXMvXCJdIGltZycpID8gZ3JpZC5xdWVyeVNlbGVjdG9yKCdhW2hyZWYqPVwiL3Nlcmllcy9cIl0nKSA6IG51bGw7XHJcbiAgICAgICAgICAgIGlmICghaW1nTGluaykgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBzZXJpZXNMaW5rcyA9IGdyaWQucXVlcnlTZWxlY3RvckFsbCgnYVtocmVmKj1cIi9zZXJpZXMvXCJdJyk7XHJcbiAgICAgICAgICAgIGxldCB0aXRsZUxpbmsgPSBudWxsO1xyXG5cclxuICAgICAgICAgICAgZm9yIChjb25zdCBsaW5rIG9mIHNlcmllc0xpbmtzKSB7XHJcbiAgICAgICAgICAgICAgICBpZiAobGluayAhPT0gaW1nTGluayAmJiBsaW5rLnRleHRDb250ZW50LnRyaW0oKS5sZW5ndGggPiAwKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgdGl0bGVMaW5rID0gbGluaztcclxuICAgICAgICAgICAgICAgICAgICBicmVhaztcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgaWYgKCF0aXRsZUxpbmspIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgaHJlZiA9IHRpdGxlTGluay5nZXRBdHRyaWJ1dGUoJ2hyZWYnKSB8fCAnJztcclxuICAgICAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9cXC9zZXJpZXNcXC8oW2EtejAtOV1bYS16MC05LV0qW2EtejAtOV0pJC9pKTtcclxuICAgICAgICAgICAgaWYgKCFtYXRjaCkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBpZCA9IG1hdGNoWzFdO1xyXG4gICAgICAgICAgICBpZiAoc2Vlbklkcy5oYXMoaWQpKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IHRpdGxlID0gdGl0bGVMaW5rLnRleHRDb250ZW50LnRyaW0oKTtcclxuICAgICAgICAgICAgaWYgKCF0aXRsZSkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBpbWcgPSBpbWdMaW5rLnF1ZXJ5U2VsZWN0b3IoJ2ltZycpO1xyXG4gICAgICAgICAgICBsZXQgY292ZXJVcmwgPSBpbWcgPyAoaW1nLmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgaW1nLmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCAnJykgOiAnJztcclxuICAgICAgICAgICAgaWYgKGNvdmVyVXJsLnN0YXJ0c1dpdGgoJy8vJykpIGNvdmVyVXJsID0gJ2h0dHBzOicgKyBjb3ZlclVybDtcclxuICAgICAgICAgICAgZWxzZSBpZiAoY292ZXJVcmwgJiYgIWNvdmVyVXJsLnN0YXJ0c1dpdGgoJ2h0dHAnKSkgY292ZXJVcmwgPSBCQVNFX1VSTCArIChjb3ZlclVybC5zdGFydHNXaXRoKCcvJykgPyAnJyA6ICcvJykgKyBjb3ZlclVybDtcclxuXHJcbiAgICAgICAgICAgIHNlZW5JZHMuYWRkKGlkKTtcclxuICAgICAgICAgICAgaXRlbXMucHVzaCh7XHJcbiAgICAgICAgICAgICAgICBpZCxcclxuICAgICAgICAgICAgICAgIHRpdGxlLFxyXG4gICAgICAgICAgICAgICAgY292ZXJVcmwsXHJcbiAgICAgICAgICAgICAgICB1cmw6IGhyZWYuc3RhcnRzV2l0aCgnaHR0cCcpID8gaHJlZiA6IEJBU0VfVVJMICsgKGhyZWYuc3RhcnRzV2l0aCgnLycpID8gJycgOiAnLycpICsgaHJlZixcclxuICAgICAgICAgICAgfSk7XHJcblxyXG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgY29uc29sZS5lcnJvcignRXJyb3IgcGFyc2luZyBsYXRlc3QgbWFuZ2EgaXRlbTonLCBlKTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgcmV0dXJuIGl0ZW1zO1xyXG59XHJcblxyXG5mdW5jdGlvbiBoYXNOZXh0UGFnZShkb2MsIGN1cnJlbnRQYWdlKSB7XHJcbiAgICBjb25zdCBuZXh0TGlua3MgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnYVtocmVmKj1cInBhZ2U9XCJdJyk7XHJcbiAgICBmb3IgKGNvbnN0IGxpbmsgb2YgbmV4dExpbmtzKSB7XHJcbiAgICAgICAgY29uc3QgaHJlZiA9IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcbiAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9wYWdlPShcXGQrKS8pO1xyXG4gICAgICAgIGlmIChtYXRjaCAmJiBwYXJzZUludChtYXRjaFsxXSkgPiBjdXJyZW50UGFnZSkge1xyXG4gICAgICAgICAgICByZXR1cm4gdHJ1ZTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgY29uc3QgYnV0dG9ucyA9IEFycmF5LmZyb20oZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJ2EsIGJ1dHRvbicpKTtcclxuICAgIGZvciAoY29uc3QgYnRuIG9mIGJ1dHRvbnMpIHtcclxuICAgICAgICBjb25zdCB0ZXh0ID0gYnRuLnRleHRDb250ZW50Py50cmltKCkudG9Mb3dlckNhc2UoKSB8fCAnJztcclxuICAgICAgICBpZiAodGV4dCA9PT0gJ25leHQnIHx8IHRleHQuaW5jbHVkZXMoJ1x1MDBCQicpIHx8IHRleHQuaW5jbHVkZXMoJ25leHQnKSkge1xyXG4gICAgICAgICAgICBpZiAoYnRuLmRpc2FibGVkKSByZXR1cm4gZmFsc2U7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBzdHlsZSA9IGJ0bi5nZXRBdHRyaWJ1dGUoJ3N0eWxlJykgfHwgJyc7XHJcbiAgICAgICAgICAgIGNvbnN0IGNsYXNzTmFtZSA9IGJ0bi5nZXRBdHRyaWJ1dGUoJ2NsYXNzJykgfHwgJyc7XHJcblxyXG4gICAgICAgICAgICBpZiAoc3R5bGUuaW5jbHVkZXMoJ2Rpc3BsYXk6bm9uZScpIHx8IHN0eWxlLmluY2x1ZGVzKCdkaXNwbGF5OiBub25lJykpIHJldHVybiBmYWxzZTtcclxuICAgICAgICAgICAgaWYgKHN0eWxlLmluY2x1ZGVzKCdwb2ludGVyLWV2ZW50czpub25lJykgfHwgc3R5bGUuaW5jbHVkZXMoJ3BvaW50ZXItZXZlbnRzOiBub25lJykpIHJldHVybiBmYWxzZTtcclxuICAgICAgICAgICAgaWYgKGNsYXNzTmFtZS5pbmNsdWRlcygnZGlzYWJsZWQnKSB8fCBjbGFzc05hbWUuaW5jbHVkZXMoJ29wYWNpdHktNTAnKSkgcmV0dXJuIGZhbHNlO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHRydWU7XHJcbiAgICAgICAgfVxyXG4gICAgfVxyXG5cclxuICAgIGNvbnN0IGhvbWVwYWdlTmV4dCA9IGRvYy5xdWVyeVNlbGVjdG9yKGBhW2hyZWY9XCIvcGFnZS8ke2N1cnJlbnRQYWdlICsgMX1cIl1gKTtcclxuICAgIGlmIChob21lcGFnZU5leHQpIHJldHVybiB0cnVlO1xyXG5cclxuICAgIHJldHVybiBmYWxzZTtcclxufVxyXG5cclxuZnVuY3Rpb24gZXh0cmFjdFBhZ2VzVmlhUmVnZXhDbHVzdGVyaW5nKGh0bWwpIHtcclxuICAgIGNvbnN0IHJlZ2V4ID0gL2h0dHBzPzpcXFxcP1xcLz9cXFxcP1xcLz9bXlwiJ1xcc1xcXFxdK1xcLig/OndlYnB8anBnfHBuZ3xqcGVnKS9naTtcclxuICAgIGNvbnN0IG1hdGNoZXMgPSBodG1sLm1hdGNoKHJlZ2V4KSB8fCBbXTtcclxuXHJcbiAgICBjb25zdCBpdGVtcyA9IFtdO1xyXG4gICAgY29uc3Qgc2VlbiA9IG5ldyBTZXQoKTtcclxuXHJcbiAgICBtYXRjaGVzLmZvckVhY2gobSA9PiB7XHJcbiAgICAgICAgbGV0IHNyYyA9IG0ucmVwbGFjZSgvXFxcXC9nLCAnJyk7XHJcbiAgICAgICAgaWYgKHNyYy5zdGFydHNXaXRoKCcvLycpKSBzcmMgPSAnaHR0cHM6JyArIHNyYztcclxuICAgICAgICBpZiAoIXNyYy5zdGFydHNXaXRoKCdodHRwJykpIHJldHVybjtcclxuICAgICAgICBpZiAoIXNyYy5pbmNsdWRlcygnZ2cuYXN1cmFjb21pYy5uZXQnKSAmJiAhc3JjLmluY2x1ZGVzKCdzdG9yYWdlJykpIHJldHVybjtcclxuICAgICAgICBpZiAoc3JjLmluY2x1ZGVzKCdsb2dvJykgfHwgc3JjLmluY2x1ZGVzKCdhdmF0YXInKSB8fCBzcmMuaW5jbHVkZXMoJ2ljb24nKSB8fCBzcmMuaW5jbHVkZXMoJ2Jhbm5lcicpKSByZXR1cm47XHJcblxyXG4gICAgICAgIGlmIChzZWVuLmhhcyhzcmMpKSByZXR1cm47XHJcbiAgICAgICAgc2Vlbi5hZGQoc3JjKTtcclxuXHJcbiAgICAgICAgY29uc3QgaWRNYXRjaCA9IHNyYy5tYXRjaCgvXFwvbWVkaWFcXC8oXFxkKylcXC8vKTtcclxuICAgICAgICBjb25zdCBtZWRpYUlkID0gaWRNYXRjaCA/IHBhcnNlSW50KGlkTWF0Y2hbMV0sIDEwKSA6IDA7XHJcblxyXG4gICAgICAgIGlmIChtZWRpYUlkID09PSAwKSByZXR1cm47XHJcblxyXG4gICAgICAgIGxldCBmaWxlbmFtZSA9IHNyYy5zcGxpdCgnLycpLnBvcCgpLnNwbGl0KCcuJylbMF07XHJcbiAgICAgICAgZmlsZW5hbWUgPSBmaWxlbmFtZS5yZXBsYWNlKC8tb3B0aW1pemVkJC8sICcnKS5yZXBsYWNlKC9fcmVzdWx0LW9wdGltaXplZCQvLCAnJyk7XHJcblxyXG4gICAgICAgIGNvbnN0IHBhZ2VOdW1NYXRjaCA9IGZpbGVuYW1lLm1hdGNoKC9eKFxcZCspLyk7XHJcbiAgICAgICAgY29uc3QgcGFnZU51bSA9IHBhZ2VOdW1NYXRjaCA/IHBhcnNlSW50KHBhZ2VOdW1NYXRjaFsxXSwgMTApIDogbnVsbDtcclxuXHJcbiAgICAgICAgaXRlbXMucHVzaCh7IHNyYywgbWVkaWFJZCwgcGFnZU51bSB9KTtcclxuICAgIH0pO1xyXG5cclxuICAgIGlmIChpdGVtcy5sZW5ndGggPT09IDApIHJldHVybiBbXTtcclxuXHJcbiAgICBjb25zdCBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUgPSBpdGVtcy5maWx0ZXIoaXRlbSA9PiBpdGVtLnBhZ2VOdW0gIT09IG51bGwpO1xyXG5cclxuICAgIGlmIChwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUubGVuZ3RoID49IDUpIHtcclxuICAgICAgICBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUuc29ydCgoYSwgYikgPT4gYS5tZWRpYUlkIC0gYi5tZWRpYUlkKTtcclxuXHJcbiAgICAgICAgY29uc3QgY2x1c3RlcnMgPSBbXTtcclxuICAgICAgICBsZXQgY3VycmVudENsdXN0ZXIgPSBbcGFnZXNXaXRoTnVtZXJpY0ZpbGVuYW1lWzBdXTtcclxuICAgICAgICBjb25zdCBSRUxBWEVEX0dBUCA9IDEwMDtcclxuXHJcbiAgICAgICAgZm9yIChsZXQgaSA9IDE7IGkgPCBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUubGVuZ3RoOyBpKyspIHtcclxuICAgICAgICAgICAgY29uc3QgcHJldiA9IHBhZ2VzV2l0aE51bWVyaWNGaWxlbmFtZVtpIC0gMV07XHJcbiAgICAgICAgICAgIGNvbnN0IGN1cnIgPSBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWVbaV07XHJcblxyXG4gICAgICAgICAgICBpZiAoY3Vyci5tZWRpYUlkIC0gcHJldi5tZWRpYUlkIDw9IFJFTEFYRURfR0FQKSB7XHJcbiAgICAgICAgICAgICAgICBjdXJyZW50Q2x1c3Rlci5wdXNoKGN1cnIpO1xyXG4gICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgICAgY2x1c3RlcnMucHVzaChjdXJyZW50Q2x1c3Rlcik7XHJcbiAgICAgICAgICAgICAgICBjdXJyZW50Q2x1c3RlciA9IFtjdXJyXTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgIH1cclxuICAgICAgICBjbHVzdGVycy5wdXNoKGN1cnJlbnRDbHVzdGVyKTtcclxuXHJcbiAgICAgICAgbGV0IGJlc3RDbHVzdGVyID0gY2x1c3RlcnNbMF07XHJcbiAgICAgICAgbGV0IGJlc3RVbmlxdWVQYWdlcyA9IG5ldyBTZXQoY2x1c3RlcnNbMF0ubWFwKHAgPT4gcC5wYWdlTnVtKSkuc2l6ZTtcclxuXHJcbiAgICAgICAgZm9yIChjb25zdCBjbHVzdGVyIG9mIGNsdXN0ZXJzKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHVuaXF1ZVBhZ2VzID0gbmV3IFNldChjbHVzdGVyLm1hcChwID0+IHAucGFnZU51bSkpLnNpemU7XHJcbiAgICAgICAgICAgIGlmICh1bmlxdWVQYWdlcyA+IGJlc3RVbmlxdWVQYWdlcykge1xyXG4gICAgICAgICAgICAgICAgYmVzdENsdXN0ZXIgPSBjbHVzdGVyO1xyXG4gICAgICAgICAgICAgICAgYmVzdFVuaXF1ZVBhZ2VzID0gdW5pcXVlUGFnZXM7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGJlc3RDbHVzdGVyLnNvcnQoKGEsIGIpID0+IGEucGFnZU51bSAtIGIucGFnZU51bSk7XHJcblxyXG4gICAgICAgIGNvbnN0IHNlZW5QYWdlTnVtcyA9IG5ldyBTZXQoKTtcclxuICAgICAgICBjb25zdCB1bmlxdWVQYWdlcyA9IFtdO1xyXG4gICAgICAgIGZvciAoY29uc3QgcGFnZSBvZiBiZXN0Q2x1c3Rlcikge1xyXG4gICAgICAgICAgICBpZiAoIXNlZW5QYWdlTnVtcy5oYXMocGFnZS5wYWdlTnVtKSkge1xyXG4gICAgICAgICAgICAgICAgc2VlblBhZ2VOdW1zLmFkZChwYWdlLnBhZ2VOdW0pO1xyXG4gICAgICAgICAgICAgICAgdW5pcXVlUGFnZXMucHVzaChwYWdlKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIHVuaXF1ZVBhZ2VzLm1hcChwID0+IHAuc3JjKTtcclxuICAgIH1cclxuXHJcbiAgICBpdGVtcy5zb3J0KChhLCBiKSA9PiBhLm1lZGlhSWQgLSBiLm1lZGlhSWQpO1xyXG5cclxuICAgIGNvbnN0IGNsdXN0ZXJzID0gW107XHJcbiAgICBsZXQgY3VycmVudENsdXN0ZXIgPSBbaXRlbXNbMF1dO1xyXG4gICAgY29uc3QgR0FQX1RPTEVSQU5DRSA9IDE7XHJcblxyXG4gICAgZm9yIChsZXQgaSA9IDE7IGkgPCBpdGVtcy5sZW5ndGg7IGkrKykge1xyXG4gICAgICAgIGNvbnN0IHByZXYgPSBpdGVtc1tpIC0gMV07XHJcbiAgICAgICAgY29uc3QgY3VyciA9IGl0ZW1zW2ldO1xyXG5cclxuICAgICAgICBpZiAoY3Vyci5tZWRpYUlkIC0gcHJldi5tZWRpYUlkIDw9IEdBUF9UT0xFUkFOQ0UpIHtcclxuICAgICAgICAgICAgY3VycmVudENsdXN0ZXIucHVzaChjdXJyKTtcclxuICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICBjbHVzdGVycy5wdXNoKGN1cnJlbnRDbHVzdGVyKTtcclxuICAgICAgICAgICAgY3VycmVudENsdXN0ZXIgPSBbY3Vycl07XHJcbiAgICAgICAgfVxyXG4gICAgfVxyXG4gICAgY2x1c3RlcnMucHVzaChjdXJyZW50Q2x1c3Rlcik7XHJcblxyXG4gICAgbGV0IG1haW5DbHVzdGVyID0gY2x1c3RlcnNbMF07XHJcbiAgICBmb3IgKGNvbnN0IGNsdXN0ZXIgb2YgY2x1c3RlcnMpIHtcclxuICAgICAgICBpZiAoY2x1c3Rlci5sZW5ndGggPiBtYWluQ2x1c3Rlci5sZW5ndGgpIHtcclxuICAgICAgICAgICAgbWFpbkNsdXN0ZXIgPSBjbHVzdGVyO1xyXG4gICAgICAgIH1cclxuICAgIH1cclxuXHJcbiAgICBjb25zdCB1c2VOdW1lcmljU29ydCA9IG1haW5DbHVzdGVyLmV2ZXJ5KGl0ZW0gPT4gaXRlbS5wYWdlTnVtICE9PSBudWxsKTtcclxuXHJcbiAgICBpZiAodXNlTnVtZXJpY1NvcnQpIHtcclxuICAgICAgICBtYWluQ2x1c3Rlci5zb3J0KChhLCBiKSA9PiBhLnBhZ2VOdW0gLSBiLnBhZ2VOdW0pO1xyXG4gICAgfSBlbHNlIHtcclxuICAgICAgICBtYWluQ2x1c3Rlci5zb3J0KChhLCBiKSA9PiBhLm1lZGlhSWQgLSBiLm1lZGlhSWQpO1xyXG4gICAgfVxyXG5cclxuICAgIHJldHVybiBtYWluQ2x1c3Rlci5tYXAocCA9PiBwLnNyYyk7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGV4dHJhY3RQYWdlc1ZpYURvbShodG1sKSB7XHJcbiAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcbiAgICBjb25zdCBwYWdlcyA9IFtdO1xyXG4gICAgY29uc3QgYWxsSW1hZ2VzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJ2ltZycpO1xyXG5cclxuICAgIGZvciAoY29uc3QgaW1nIG9mIGFsbEltYWdlcykge1xyXG4gICAgICAgIGNvbnN0IGFsdCA9IGltZy5nZXRBdHRyaWJ1dGUoJ2FsdCcpIHx8ICcnO1xyXG4gICAgICAgIGNvbnN0IHBhZ2VNYXRjaCA9IGFsdC5tYXRjaCgvY2hhcHRlclxccytwYWdlXFxzKyhcXGQrKS9pKTtcclxuXHJcbiAgICAgICAgaWYgKHBhZ2VNYXRjaCkge1xyXG4gICAgICAgICAgICBjb25zdCBwYWdlTnVtID0gcGFyc2VJbnQocGFnZU1hdGNoWzFdLCAxMCk7XHJcbiAgICAgICAgICAgIGxldCBzcmMgPSBpbWcuZ2V0QXR0cmlidXRlKCdzcmMnKSB8fCBpbWcuZ2V0QXR0cmlidXRlKCdkYXRhLXNyYycpIHx8ICcnO1xyXG5cclxuICAgICAgICAgICAgaWYgKCFzcmMpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgaWYgKHNyYy5zdGFydHNXaXRoKCcvLycpKSBzcmMgPSAnaHR0cHM6JyArIHNyYztcclxuICAgICAgICAgICAgZWxzZSBpZiAoIXNyYy5zdGFydHNXaXRoKCdodHRwJykpIHNyYyA9IEJBU0VfVVJMICsgKHNyYy5zdGFydHNXaXRoKCcvJykgPyAnJyA6ICcvJykgKyBzcmM7XHJcblxyXG4gICAgICAgICAgICBpZiAoIXNyYy5pbmNsdWRlcygnZ2cuYXN1cmFjb21pYy5uZXQnKSAmJiAhc3JjLmluY2x1ZGVzKCdzdG9yYWdlJykpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgcGFnZXMucHVzaCh7IHNyYywgcGFnZU51bSB9KTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgcGFnZXMuc29ydCgoYSwgYikgPT4gYS5wYWdlTnVtIC0gYi5wYWdlTnVtKTtcclxuXHJcbiAgICByZXR1cm4gcGFnZXMubWFwKHAgPT4gcC5zcmMpO1xyXG59XHJcblxyXG5mdW5jdGlvbiBleHRyYWN0UGFnZXNGcm9tTmV4dEpTUGF5bG9hZChodG1sKSB7XHJcbiAgICAvLyBOZXh0LmpzIFJTQyBlbWJlZHMgY2hhcHRlciBkYXRhIGluIHRoZSBIVE1MIGluY2x1ZGluZyBhIHBhZ2VzIGFycmF5XHJcbiAgICAvLyBXZSdsbCBzZWFyY2ggZm9yIHRoZSBwYWdlcyBwYXR0ZXJuIGRpcmVjdGx5IGluIHRoZSBIVE1MXHJcblxyXG4gICAgLy8gU3RyYXRlZ3kgMTogTG9vayBmb3IgXCJwYWdlc1wiIGFycmF5IHdpdGggb3JkZXIgYW5kIHVybCBmaWVsZHNcclxuICAgIC8vIFBhdHRlcm4gbWF0Y2hlczogXCJwYWdlc1wiOlt7XCJvcmRlclwiOjEsXCJ1cmxcIjpcIi4uLlwifSx7XCJvcmRlclwiOjIsXCJ1cmxcIjpcIi4uLlwifV1cclxuICAgIC8vIEhhbmRsZXMgZXNjYXBlZCBxdW90ZXMgaW4gdGhlIEpTT05cclxuXHJcbiAgICAvLyBGaXJzdCwgdHJ5IHRvIGZpbmQgYWxsIFVSTHMgdGhhdCBmb2xsb3cgdGhlIFwib3JkZXJcIjpOLFwidXJsXCI6XCIuLi5cIiBwYXR0ZXJuXHJcbiAgICBjb25zdCBvcmRlclVybFBhdHRlcm4gPSAvXFxcXD9cIm9yZGVyXFxcXD9cIlxccyo6XFxzKihcXGQrKVxccyosXFxzKlxcXFw/XCJ1cmxcXFxcP1wiXFxzKjpcXHMqXFxcXD9cIihodHRwcz86W15cIl0rKVxcXFw/XCIvZztcclxuICAgIGNvbnN0IHBhZ2VzV2l0aE9yZGVyID0gW107XHJcbiAgICBsZXQgbWF0Y2g7XHJcblxyXG4gICAgd2hpbGUgKChtYXRjaCA9IG9yZGVyVXJsUGF0dGVybi5leGVjKGh0bWwpKSAhPT0gbnVsbCkge1xyXG4gICAgICAgIGNvbnN0IG9yZGVyID0gcGFyc2VJbnQobWF0Y2hbMV0sIDEwKTtcclxuICAgICAgICBsZXQgdXJsID0gbWF0Y2hbMl07XHJcblxyXG4gICAgICAgIC8vIFVuZXNjYXBlIHRoZSBVUkxcclxuICAgICAgICB1cmwgPSB1cmxcclxuICAgICAgICAgICAgLnJlcGxhY2UoL1xcXFxcXFxcL2csICcnKVxyXG4gICAgICAgICAgICAucmVwbGFjZSgvXFxcXHUwMDJGL2csICcvJylcclxuICAgICAgICAgICAgLnJlcGxhY2UoL1xcXFxcXC8vZywgJy8nKTtcclxuXHJcbiAgICAgICAgLy8gT25seSBpbmNsdWRlIFVSTHMgZnJvbSBhc3VyYSdzIENETlxyXG4gICAgICAgIGlmICh1cmwuaW5jbHVkZXMoJ2dnLmFzdXJhY29taWMubmV0JykgJiYgdXJsLmluY2x1ZGVzKCcvc3RvcmFnZS9tZWRpYS8nKSkge1xyXG4gICAgICAgICAgICAvLyBTdHJpcCB0cmFpbGluZyBiYWNrc2xhc2ggaWYgcHJlc2VudFxyXG4gICAgICAgICAgICB1cmwgPSB1cmwucmVwbGFjZSgvXFxcXCskLywgJycpO1xyXG4gICAgICAgICAgICBwYWdlc1dpdGhPcmRlci5wdXNoKHsgb3JkZXIsIHVybCB9KTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgaWYgKHBhZ2VzV2l0aE9yZGVyLmxlbmd0aCA+IDApIHtcclxuICAgICAgICAvLyBTb3J0IGJ5IG9yZGVyIGFuZCByZXR1cm4gVVJMc1xyXG4gICAgICAgIHBhZ2VzV2l0aE9yZGVyLnNvcnQoKGEsIGIpID0+IGEub3JkZXIgLSBiLm9yZGVyKTtcclxuICAgICAgICByZXR1cm4gcGFnZXNXaXRoT3JkZXIubWFwKHAgPT4gcC51cmwpO1xyXG4gICAgfVxyXG5cclxuICAgIC8vIFN0cmF0ZWd5IDI6IExvb2sgZm9yIFVSTCBwYXR0ZXJuIGRpcmVjdGx5IGFmdGVyIFwicGFnZXNcIjpbIFxyXG4gICAgLy8gRmluZCB0aGUgcGFnZXMgYXJyYXkgc2VjdGlvblxyXG4gICAgY29uc3QgcGFnZXNBcnJheU1hdGNoID0gaHRtbC5tYXRjaCgvXFxcXD9cInBhZ2VzXFxcXD9cIlxccyo6XFxzKlxcWyhbXFxzXFxTXSo/KVxcXSg/PVxccypbLH1cXF1dKS8pO1xyXG4gICAgaWYgKHBhZ2VzQXJyYXlNYXRjaCkge1xyXG4gICAgICAgIGNvbnN0IHBhZ2VzQ29udGVudCA9IHBhZ2VzQXJyYXlNYXRjaFsxXTtcclxuXHJcbiAgICAgICAgLy8gRXh0cmFjdCBhbGwgVVJMcyBmcm9tIHRoaXMgc2VjdGlvblxyXG4gICAgICAgIGNvbnN0IHVybFBhdHRlcm4gPSAvXFxcXD9cInVybFxcXFw/XCJcXHMqOlxccypcXFxcP1wiKGh0dHBzPzpcXC9cXC9nZ1xcLmFzdXJhY29taWNcXC5uZXRbXlwiXSspXFxcXD9cIi9nO1xyXG4gICAgICAgIGNvbnN0IHVybHMgPSBbXTtcclxuXHJcbiAgICAgICAgd2hpbGUgKChtYXRjaCA9IHVybFBhdHRlcm4uZXhlYyhwYWdlc0NvbnRlbnQpKSAhPT0gbnVsbCkge1xyXG4gICAgICAgICAgICBsZXQgdXJsID0gbWF0Y2hbMV07XHJcbiAgICAgICAgICAgIHVybCA9IHVybC5yZXBsYWNlKC9cXFxcLyAvIGcsICcvJykucmVwbGFjZSgvXFxcXHUwMDJGL2csICcvJyk7XHJcblxyXG4gICAgICAgICAgICBpZiAodXJsLmluY2x1ZGVzKCdnZy5hc3VyYWNvbWljLm5ldCcpKSB7XHJcbiAgICAgICAgICAgICAgICAvLyBTdHJpcCB0cmFpbGluZyBiYWNrc2xhc2ggaWYgcHJlc2VudFxyXG4gICAgICAgICAgICAgICAgdXJsID0gdXJsLnJlcGxhY2UoL1xcXFwrJC8sICcnKTtcclxuICAgICAgICAgICAgICAgIHVybHMucHVzaCh1cmwpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBpZiAodXJscy5sZW5ndGggPiAwKSB7XHJcbiAgICAgICAgICAgIHJldHVybiB1cmxzO1xyXG4gICAgICAgIH1cclxuICAgIH1cclxuXHJcbiAgICAvLyBTdHJhdGVneSAzOiBMb29rIGZvciBvcHRpbWl6ZWQud2VicCBVUkxzIGluIGEgcGFnZXMgY29udGV4dFxyXG4gICAgLy8gRmluZCBVUkxzIHRoYXQgbG9vayBsaWtlIGNoYXB0ZXIgcGFnZXMgYmFzZWQgb24gdGhlaXIgc3RydWN0dXJlXHJcbiAgICBjb25zdCBjZG5QYXR0ZXJuID0gL2h0dHBzPzpcXFxcP1xcL1xcXFw/XFwvZ2dcXC5hc3VyYWNvbWljXFwubmV0XFxcXD9cXC9zdG9yYWdlXFxcXD9cXC9tZWRpYVxcXFw/XFwvXFxkK1xcXFw/XFwvY29udmVyc2lvbnNcXFxcP1xcL1teXCInXFxzXFxcXF0rb3B0aW1pemVkXFwud2VicC9nO1xyXG4gICAgY29uc3QgY2RuVXJscyA9IFtdO1xyXG5cclxuICAgIHdoaWxlICgobWF0Y2ggPSBjZG5QYXR0ZXJuLmV4ZWMoaHRtbCkpICE9PSBudWxsKSB7XHJcbiAgICAgICAgbGV0IHVybCA9IG1hdGNoWzBdXHJcbiAgICAgICAgICAgIC5yZXBsYWNlKC9cXFxcXFxcXC9nLCAnJylcclxuICAgICAgICAgICAgLnJlcGxhY2UoL1xcXFx1MDAyRi9nLCAnLycpXHJcbiAgICAgICAgICAgIC5yZXBsYWNlKC9cXFxcXFwvL2csICcvJyk7XHJcblxyXG4gICAgICAgIC8vIEF2b2lkIGR1cGxpY2F0ZXNcclxuICAgICAgICBpZiAoIWNkblVybHMuaW5jbHVkZXModXJsKSkge1xyXG4gICAgICAgICAgICBjZG5VcmxzLnB1c2godXJsKTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgLy8gRmlsdGVyIHRvIG9ubHkgaW5jbHVkZSBVUkxzIHRoYXQgYXBwZWFyIG5lYXIgXCJvcmRlclwiIGZpZWxkcyAobGlrZWx5IGNoYXB0ZXIgcGFnZXMpXHJcbiAgICAvLyBDaGVjayBpZiB0aGVzZSBVUkxzIGFwcGVhciBpbiBhIHBhZ2VzIGNvbnRleHRcclxuICAgIGlmIChjZG5VcmxzLmxlbmd0aCA+IDApIHtcclxuICAgICAgICAvLyBDaGVjayBpZiBhbnkgb2YgdGhlc2UgVVJMcyBhcHBlYXIgbmVhciBhbiBcIm9yZGVyXCIgZmllbGRcclxuICAgICAgICBjb25zdCBwYWdlVXJscyA9IGNkblVybHMuZmlsdGVyKHVybCA9PiB7XHJcbiAgICAgICAgICAgIGNvbnN0IGVzY2FwZWRVcmwgPSB1cmwucmVwbGFjZSgvWy4qKz9eJHt9KCl8W1xcXVxcXFxdL2csICdcXFxcJCYnKTtcclxuICAgICAgICAgICAgY29uc3QgY29udGV4dFBhdHRlcm4gPSBuZXcgUmVnRXhwKGBcIm9yZGVyXCJcXFxccyo6XFxcXHMqXFxcXGQrW159XSoke2VzY2FwZWRVcmwuc3Vic3RyaW5nKDAsIDUwKX1gKTtcclxuICAgICAgICAgICAgcmV0dXJuIGNvbnRleHRQYXR0ZXJuLnRlc3QoaHRtbCk7XHJcbiAgICAgICAgfSk7XHJcblxyXG4gICAgICAgIGlmIChwYWdlVXJscy5sZW5ndGggPiAwKSB7XHJcbiAgICAgICAgICAgIHJldHVybiBwYWdlVXJscztcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgcmV0dXJuIFtdO1xyXG59XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuICAgIGFzeW5jIG5vcm1hbGl6ZVRhY2hpVVJMKHJhd0lkLCB0aXRsZSkge1xyXG4gICAgICAgIGlmICghdGl0bGUpIHJldHVybiByYXdJZDtcclxuXHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgcmVzdWx0cyA9IGF3YWl0IHdpbmRvdy5fX0VYVEVOU0lPTl9FWFBPUlRTX18uc2VhcmNoTWFuZ2EodGl0bGUsIDEpO1xyXG4gICAgICAgICAgICBpZiAocmVzdWx0cyAmJiByZXN1bHRzLm1hbmdhICYmIHJlc3VsdHMubWFuZ2EubGVuZ3RoID4gMCkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcmVzb2x2ZWRJZCA9IHJlc3VsdHMubWFuZ2FbMF0uaWQ7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gcmVzb2x2ZWRJZDtcclxuICAgICAgICAgICAgfSBlbHNlIHtcclxuICAgICAgICAgICAgICAgIHJldHVybiBgW05PLVJFU1VMVFNdJHtyYXdJZH1gO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICByZXR1cm4gYFtFUlJPUi0ke2UubWVzc2FnZS5zdWJzdHJpbmcoMCwgMzApfV0ke3Jhd0lkfWA7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHJldHVybiByYXdJZDtcclxuICAgIH0sXHJcblxyXG4gICAgZ2V0VGFjaGl5b21pU291cmNlTmFtZXMoKSB7XHJcbiAgICAgICAgcmV0dXJuIFtcclxuICAgICAgICAgICAgJ0FzdXJhU2NhbnMnLFxyXG4gICAgICAgICAgICAnQXN1cmEgU2NhbnMnLFxyXG4gICAgICAgICAgICAnQXN1cmFDb21pYycsXHJcbiAgICAgICAgICAgICdhc3VyYXNjYW5zJ1xyXG4gICAgICAgIF07XHJcbiAgICB9LFxyXG5cclxuICAgIGdldEltYWdlSGVhZGVycygpIHtcclxuICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICAnUmVmZXJlcic6IEJBU0VfVVJMICsgJy8nLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldFBvcHVsYXJNYW5nYShwYWdlKSB7XHJcbiAgICAgICAgY29uc3QgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcz9wYWdlPSR7cGFnZX0mb3JkZXI9cG9wdWxhcmA7XHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYyksXHJcbiAgICAgICAgICAgIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MsIHBhZ2UpLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldExhdGVzdE1hbmdhKHBhZ2UpIHtcclxuICAgICAgICBjb25zdCB1cmwgPSBwYWdlID09PSAxID8gYCR7QkFTRV9VUkx9L2AgOiBgJHtCQVNFX1VSTH0vcGFnZS8ke3BhZ2V9YDtcclxuICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICBtYW5nYTogcGFyc2VMYXRlc3RNYW5nYShkb2MpLFxyXG4gICAgICAgICAgICBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jLCBwYWdlKSxcclxuICAgICAgICB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBzZWFyY2hNYW5nYShxdWVyeSwgcGFnZSkge1xyXG4gICAgICAgIGNvbnN0IHVybCA9IGAke0JBU0VfVVJMfS9zZXJpZXM/cGFnZT0ke3BhZ2V9Jm5hbWU9JHtlbmNvZGVVUklDb21wb25lbnQocXVlcnkpfWA7XHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYyksXHJcbiAgICAgICAgICAgIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MsIHBhZ2UpLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldE1hbmdhRGV0YWlscyhtYW5nYUlkKSB7XHJcbiAgICAgICAgbGV0IHVybCA9IGAke0JBU0VfVVJMfS9zZXJpZXMvJHttYW5nYUlkfWA7XHJcbiAgICAgICAgaWYgKG1hbmdhSWQuc3RhcnRzV2l0aCgnaHR0cCcpKSB7XHJcbiAgICAgICAgICAgIHVybCA9IG1hbmdhSWQ7XHJcbiAgICAgICAgfSBlbHNlIGlmIChtYW5nYUlkLnN0YXJ0c1dpdGgoJy8nKSkge1xyXG4gICAgICAgICAgICBjb25zdCBzbHVnID0gbWFuZ2FJZC5zcGxpdCgnLycpLmZpbHRlcihCb29sZWFuKS5wb3AoKTtcclxuICAgICAgICAgICAgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke3NsdWd9YDtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgIGxldCB0aXRsZSA9ICcnO1xyXG4gICAgICAgIGNvbnN0IHRpdGxlRWwgPSBkb2MucXVlcnlTZWxlY3Rvcignc3Bhbi50ZXh0LXhsLmZvbnQtYm9sZCcpO1xyXG4gICAgICAgIGlmICh0aXRsZUVsKSB7XHJcbiAgICAgICAgICAgIHRpdGxlID0gdGl0bGVFbC50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgaWYgKCF0aXRsZSkge1xyXG4gICAgICAgICAgICBjb25zdCBvZ1RpdGxlID0gZG9jLnF1ZXJ5U2VsZWN0b3IoJ21ldGFbcHJvcGVydHk9XCJvZzp0aXRsZVwiXScpO1xyXG4gICAgICAgICAgICBjb25zdCBvZ0NvbnRlbnQgPSBvZ1RpdGxlPy5nZXRBdHRyaWJ1dGUoJ2NvbnRlbnQnKSB8fCAnJztcclxuICAgICAgICAgICAgdGl0bGUgPSBvZ0NvbnRlbnQucmVwbGFjZSgvIC0gQXN1cmEgU2NhbnMkL2ksICcnKS50cmltKCkgfHwgbWFuZ2FJZDtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGxldCBjb3ZlclVybCA9ICcnO1xyXG4gICAgICAgIGNvbnN0IHBvc3RlckltZyA9IGRvYy5xdWVyeVNlbGVjdG9yKCdpbWdbYWx0PVwicG9zdGVyXCJdJyk7XHJcbiAgICAgICAgaWYgKHBvc3RlckltZykge1xyXG4gICAgICAgICAgICBjb3ZlclVybCA9IHBvc3RlckltZy5nZXRBdHRyaWJ1dGUoJ3NyYycpIHx8IHBvc3RlckltZy5nZXRBdHRyaWJ1dGUoJ2RhdGEtc3JjJykgfHwgJyc7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmICghY292ZXJVcmwpIHtcclxuICAgICAgICAgICAgY29uc3Qgb2dJbWFnZSA9IGRvYy5xdWVyeVNlbGVjdG9yKCdtZXRhW3Byb3BlcnR5PVwib2c6aW1hZ2VcIl0nKTtcclxuICAgICAgICAgICAgY292ZXJVcmwgPSBvZ0ltYWdlPy5nZXRBdHRyaWJ1dGUoJ2NvbnRlbnQnKSB8fCAnJztcclxuICAgICAgICB9XHJcbiAgICAgICAgaWYgKCFjb3ZlclVybCkge1xyXG4gICAgICAgICAgICBjb25zdCBpbWcgPSBkb2MucXVlcnlTZWxlY3RvcignaW1nW3NyYyo9XCJzdG9yYWdlXCJdJyk7XHJcbiAgICAgICAgICAgIGNvdmVyVXJsID0gaW1nPy5nZXRBdHRyaWJ1dGUoJ3NyYycpIHx8ICcnO1xyXG4gICAgICAgIH1cclxuICAgICAgICBpZiAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLy8nKSkgY292ZXJVcmwgPSAnaHR0cHM6JyArIGNvdmVyVXJsO1xyXG4gICAgICAgIGVsc2UgaWYgKGNvdmVyVXJsICYmICFjb3ZlclVybC5zdGFydHNXaXRoKCdodHRwJykpIGNvdmVyVXJsID0gQkFTRV9VUkwgKyAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLycpID8gJycgOiAnLycpICsgY292ZXJVcmw7XHJcblxyXG4gICAgICAgIGxldCBkZXNjcmlwdGlvbiA9ICcnO1xyXG4gICAgICAgIGNvbnN0IGhlYWRlcnMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnaDMnKTtcclxuICAgICAgICBmb3IgKGNvbnN0IGggb2YgaGVhZGVycykge1xyXG4gICAgICAgICAgICBpZiAoaC50ZXh0Q29udGVudD8udG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnc3lub3BzaXMnKSkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcGFyZW50ID0gaC5wYXJlbnRFbGVtZW50O1xyXG4gICAgICAgICAgICAgICAgaWYgKHBhcmVudCkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHAgPSBwYXJlbnQucXVlcnlTZWxlY3RvcigncCcpO1xyXG4gICAgICAgICAgICAgICAgICAgIGlmIChwKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uID0gcC50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBicmVhaztcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAgICAgbGV0IG5leHQgPSBoLm5leHRFbGVtZW50U2libGluZztcclxuICAgICAgICAgICAgICAgIHdoaWxlIChuZXh0ICYmIG5leHQudGFnTmFtZSAhPT0gJ0gzJykge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHRleHQgPSBuZXh0LnRleHRDb250ZW50Py50cmltKCk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKHRleHQgJiYgdGV4dC5sZW5ndGggPiAyMCAmJiAhdGV4dC50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKCdrZXl3b3JkcycpKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uID0gdGV4dDtcclxuICAgICAgICAgICAgICAgICAgICAgICAgYnJlYWs7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgICAgIG5leHQgPSBuZXh0Lm5leHRFbGVtZW50U2libGluZztcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIGJyZWFrO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmICghZGVzY3JpcHRpb24pIHtcclxuICAgICAgICAgICAgY29uc3QgbWV0YURlc2MgPSBkb2MucXVlcnlTZWxlY3RvcignbWV0YVtuYW1lPVwiZGVzY3JpcHRpb25cIl0nKTtcclxuICAgICAgICAgICAgZGVzY3JpcHRpb24gPSBtZXRhRGVzYz8uZ2V0QXR0cmlidXRlKCdjb250ZW50JykgfHwgJyc7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGRlc2NyaXB0aW9uID0gZGVzY3JpcHRpb24udHJpbSgpO1xyXG5cclxuICAgICAgICBjb25zdCBnZW5yZXMgPSBbXTtcclxuICAgICAgICBjb25zdCBnZW5yZUJ1dHRvbnMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnYnV0dG9uJyk7XHJcbiAgICAgICAgZm9yIChjb25zdCBidG4gb2YgZ2VucmVCdXR0b25zKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGdlbnJlID0gYnRuLnRleHRDb250ZW50Py50cmltKCk7XHJcbiAgICAgICAgICAgIGlmIChnZW5yZSAmJiBnZW5yZS5sZW5ndGggPiAxICYmIGdlbnJlLmxlbmd0aCA8IDMwICYmXHJcbiAgICAgICAgICAgICAgICAhZ2VucmUudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnc3RhcnQnKSAmJlxyXG4gICAgICAgICAgICAgICAgIWdlbnJlLnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoJ2FkZCcpICYmXHJcbiAgICAgICAgICAgICAgICAhZ2VucmUudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnY2hhcHRlcicpICYmXHJcbiAgICAgICAgICAgICAgICAhZ2VucmVzLmluY2x1ZGVzKGdlbnJlKSkge1xyXG4gICAgICAgICAgICAgICAgZ2VucmVzLnB1c2goZ2VucmUpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBsZXQgc3RhdHVzID0gJ3Vua25vd24nO1xyXG4gICAgICAgIGNvbnN0IHN0YXR1c0xhYmVsID0gQXJyYXkuZnJvbShkb2MucXVlcnlTZWxlY3RvckFsbCgnaDMnKSkuZmluZChlbCA9PiBlbC50ZXh0Q29udGVudD8udHJpbSgpID09PSAnU3RhdHVzJyk7XHJcbiAgICAgICAgaWYgKHN0YXR1c0xhYmVsICYmIHN0YXR1c0xhYmVsLm5leHRFbGVtZW50U2libGluZykge1xyXG4gICAgICAgICAgICBzdGF0dXMgPSBzdGF0dXNMYWJlbC5uZXh0RWxlbWVudFNpYmxpbmcudGV4dENvbnRlbnQ/LnRyaW0oKS50b0xvd2VyQ2FzZSgpIHx8ICd1bmtub3duJztcclxuICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICBjb25zdCBzdGF0dXNNYXRjaCA9IGh0bWwubWF0Y2goLz5cXHMqKE9uZ29pbmd8Q29tcGxldGVkfEhpYXR1c3xEcm9wcGVkKVxccyo8L2kpO1xyXG4gICAgICAgICAgICBpZiAoc3RhdHVzTWF0Y2gpIHN0YXR1cyA9IHN0YXR1c01hdGNoWzFdLnRvTG93ZXJDYXNlKCk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBsZXQgYXV0aG9yID0gJyc7XHJcbiAgICAgICAgY29uc3QgYXV0aG9yTGFiZWwgPSBBcnJheS5mcm9tKGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdoMycpKS5maW5kKGVsID0+IGVsLnRleHRDb250ZW50Py50cmltKCkgPT09ICdBdXRob3InKTtcclxuICAgICAgICBpZiAoYXV0aG9yTGFiZWwgJiYgYXV0aG9yTGFiZWwubmV4dEVsZW1lbnRTaWJsaW5nKSB7XHJcbiAgICAgICAgICAgIGF1dGhvciA9IGF1dGhvckxhYmVsLm5leHRFbGVtZW50U2libGluZy50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGF1dGhvck1hdGNoID0gaHRtbC5tYXRjaCgvQXV0aG9yWzpcXHNdKyhbXjxcXG5dKykvaSk7XHJcbiAgICAgICAgICAgIGlmIChhdXRob3JNYXRjaCkgYXV0aG9yID0gYXV0aG9yTWF0Y2hbMV0udHJpbSgpO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgaWQ6IG1hbmdhSWQsXHJcbiAgICAgICAgICAgIHRpdGxlLFxyXG4gICAgICAgICAgICBjb3ZlclVybCxcclxuICAgICAgICAgICAgYXV0aG9yOiBhdXRob3IgfHwgJ1Vua25vd24nLFxyXG4gICAgICAgICAgICBhcnRpc3Q6IGF1dGhvciB8fCAnVW5rbm93bicsXHJcbiAgICAgICAgICAgIGRlc2NyaXB0aW9uLFxyXG4gICAgICAgICAgICBzdGF0dXMsXHJcbiAgICAgICAgICAgIGdlbnJlcyxcclxuICAgICAgICAgICAgdXJsLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldENoYXB0ZXJMaXN0KG1hbmdhSWQpIHtcclxuICAgICAgICBsZXQgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke21hbmdhSWR9YDtcclxuICAgICAgICBpZiAobWFuZ2FJZC5zdGFydHNXaXRoKCdodHRwJykpIHtcclxuICAgICAgICAgICAgdXJsID0gbWFuZ2FJZDtcclxuICAgICAgICB9IGVsc2UgaWYgKG1hbmdhSWQuc3RhcnRzV2l0aCgnLycpKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHNsdWcgPSBtYW5nYUlkLnNwbGl0KCcvJykuZmlsdGVyKEJvb2xlYW4pLnBvcCgpO1xyXG4gICAgICAgICAgICB1cmwgPSBgJHtCQVNFX1VSTH0vc2VyaWVzLyR7c2x1Z31gO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgY29uc3QgY2hhcHRlcnMgPSBbXTtcclxuICAgICAgICBjb25zdCBzZWVuQ2hhcHRlcnMgPSBuZXcgU2V0KCk7XHJcblxyXG4gICAgICAgIGNvbnN0IGNoYXB0ZXJMaW5rcyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdhW2hyZWYqPVwiL2NoYXB0ZXIvXCJdJyk7XHJcblxyXG4gICAgICAgIGZvciAoY29uc3QgbGluayBvZiBjaGFwdGVyTGlua3MpIHtcclxuICAgICAgICAgICAgY29uc3QgaHJlZiA9IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyTWF0Y2ggPSBocmVmLm1hdGNoKC9cXC9jaGFwdGVyXFwvKFxcZCsoPzpcXC5cXGQrKT8pL2kpO1xyXG4gICAgICAgICAgICBpZiAoIWNoYXB0ZXJNYXRjaCkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyTnVtID0gY2hhcHRlck1hdGNoWzFdO1xyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyTnVtYmVyID0gcGFyc2VGbG9hdChjaGFwdGVyTnVtKTtcclxuXHJcbiAgICAgICAgICAgIGlmIChzZWVuQ2hhcHRlcnMuaGFzKGNoYXB0ZXJOdW1iZXIpKSBjb250aW51ZTtcclxuICAgICAgICAgICAgc2VlbkNoYXB0ZXJzLmFkZChjaGFwdGVyTnVtYmVyKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJJZCA9IGAke21hbmdhSWR9L2NoYXB0ZXIvJHtjaGFwdGVyTnVtfWA7XHJcbiAgICAgICAgICAgIGxldCB0aXRsZSA9IGxpbmsudGV4dENvbnRlbnQ/LnRyaW0oKSB8fCBgQ2hhcHRlciAke2NoYXB0ZXJOdW1iZXJ9YDtcclxuXHJcbiAgICAgICAgICAgIHRpdGxlID0gdGl0bGUucmVwbGFjZSgvXFxzKy9nLCAnICcpLnRyaW0oKTtcclxuICAgICAgICAgICAgdGl0bGUgPSB0aXRsZS5yZXBsYWNlKC9eKE5ld3xGaXJzdClcXHMqQ2hhcHRlclxccyovaSwgJycpO1xyXG4gICAgICAgICAgICB0aXRsZSA9IHRpdGxlLnJlcGxhY2UoL1xccyooSmFudWFyeXxGZWJydWFyeXxNYXJjaHxBcHJpbHxNYXl8SnVuZXxKdWx5fEF1Z3VzdHxTZXB0ZW1iZXJ8T2N0b2JlcnxOb3ZlbWJlcnxEZWNlbWJlcilcXHMrXFxkezEsMn0oPzpzdHxuZHxyZHx0aCk/LD9cXHMqXFxkezR9XFxzKiQvaSwgJycpO1xyXG4gICAgICAgICAgICB0aXRsZSA9IHRpdGxlLnRyaW0oKTtcclxuXHJcbiAgICAgICAgICAgIGxldCB1cGxvYWREYXRlO1xyXG4gICAgICAgICAgICBjb25zdCBwYXJlbnQgPSBsaW5rLmNsb3Nlc3QoJ2RpdiwgYScpO1xyXG4gICAgICAgICAgICBpZiAocGFyZW50KSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBkYXRlVGV4dCA9IHBhcmVudC50ZXh0Q29udGVudCB8fCAnJztcclxuICAgICAgICAgICAgICAgIGNvbnN0IGRhdGVNYXRjaCA9IGRhdGVUZXh0Lm1hdGNoKC8oXFx3KyBcXGQrKD86c3R8bmR8cmR8dGgpPyw/IFxcZHs0fSkvaSk7XHJcbiAgICAgICAgICAgICAgICBpZiAoZGF0ZU1hdGNoKSB1cGxvYWREYXRlID0gRGF0ZS5wYXJzZShkYXRlTWF0Y2hbMV0pO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyVXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke21hbmdhSWR9L2NoYXB0ZXIvJHtjaGFwdGVyTnVtfWA7XHJcblxyXG4gICAgICAgICAgICBjaGFwdGVycy5wdXNoKHtcclxuICAgICAgICAgICAgICAgIGlkOiBjaGFwdGVySWQsXHJcbiAgICAgICAgICAgICAgICB0aXRsZTogdGl0bGUuaW5jbHVkZXMoJ0NoYXB0ZXInKSA/IHRpdGxlIDogYENoYXB0ZXIgJHtjaGFwdGVyTnVtYmVyfWAsXHJcbiAgICAgICAgICAgICAgICBjaGFwdGVyTnVtYmVyLFxyXG4gICAgICAgICAgICAgICAgdXJsOiBjaGFwdGVyVXJsLFxyXG4gICAgICAgICAgICAgICAgdXBsb2FkRGF0ZTogaXNOYU4odXBsb2FkRGF0ZSkgPyB1bmRlZmluZWQgOiB1cGxvYWREYXRlLFxyXG4gICAgICAgICAgICB9KTtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGNoYXB0ZXJzLnNvcnQoKGEsIGIpID0+IGIuY2hhcHRlck51bWJlciAtIGEuY2hhcHRlck51bWJlcik7XHJcbiAgICAgICAgcmV0dXJuIGNoYXB0ZXJzO1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBnZXRDaGFwdGVyUGFnZXMoY2hhcHRlcklkKSB7XHJcbiAgICAgICAgY29uc3QgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke2NoYXB0ZXJJZH1gO1xyXG5cclxuICAgICAgICAvLyBVc2UgYnJvd3NlckZldGNoIHRvIGdldCBKYXZhU2NyaXB0LXJlbmRlcmVkIEhUTUwgKE5leHQuanMgcmVuZGVycyBpbWFnZXMgdmlhIEpTKVxyXG4gICAgICAgIGxldCBodG1sO1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGlmICh0eXBlb2YgYnJvd3NlckZldGNoID09PSAnZnVuY3Rpb24nKSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGJyb3dzZXJGZXRjaCh1cmwpO1xyXG4gICAgICAgICAgICAgICAgaHRtbCA9IGF3YWl0IHJlc3BvbnNlLnRleHQoKTtcclxuICAgICAgICAgICAgfSBlbHNlIHtcclxuICAgICAgICAgICAgICAgIC8vIEZhbGxiYWNrIHRvIHJlZ3VsYXIgZmV0Y2ggaWYgYnJvd3NlckZldGNoIG5vdCBhdmFpbGFibGVcclxuICAgICAgICAgICAgICAgIGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgLy8gRmFsbGJhY2sgdG8gcmVndWxhciBmZXRjaCBvbiBlcnJvclxyXG4gICAgICAgICAgICBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICAvLyBUcnkgRE9NIGV4dHJhY3Rpb24gZmlyc3QgKGZvciBjaGFwdGVycyB3aXRoIHJlbmRlcmVkIGltYWdlcyBhbmQgYWx0IHRleHQpXHJcbiAgICAgICAgLy8gVGhpcyBpcyBtb3N0IHJlbGlhYmxlIHdoZW4gYnJvd3NlciByZW5kZXJzIHRoZSBwYWdlXHJcbiAgICAgICAgY29uc3QgZG9tUmVzdWx0ID0gZXh0cmFjdFBhZ2VzVmlhRG9tKGh0bWwpO1xyXG4gICAgICAgIGlmIChkb21SZXN1bHQubGVuZ3RoID4gMCkge1xyXG4gICAgICAgICAgICByZXR1cm4gZG9tUmVzdWx0O1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgLy8gVHJ5IE5leHQuanMgUlNDIHBheWxvYWQgZXh0cmFjdGlvbiAoZm9yIGVtYmVkZGVkIEpTT04gZGF0YSlcclxuICAgICAgICBjb25zdCBuZXh0SlNSZXN1bHQgPSBleHRyYWN0UGFnZXNGcm9tTmV4dEpTUGF5bG9hZChodG1sKTtcclxuICAgICAgICBpZiAobmV4dEpTUmVzdWx0Lmxlbmd0aCA+IDApIHtcclxuICAgICAgICAgICAgcmV0dXJuIG5leHRKU1Jlc3VsdDtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIC8vIEZhbGwgYmFjayB0byByZWdleCBjbHVzdGVyaW5nIGFzIGxhc3QgcmVzb3J0XHJcbiAgICAgICAgY29uc3QgcmVnZXhSZXN1bHQgPSBleHRyYWN0UGFnZXNWaWFSZWdleENsdXN0ZXJpbmcoaHRtbCk7XHJcbiAgICAgICAgcmV0dXJuIHJlZ2V4UmVzdWx0O1xyXG4gICAgfSxcclxuXHJcbiAgICBnZXRJbWFnZUhlYWRlcnMoKSB7XHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgJ1JlZmVyZXInOiBCQVNFX1VSTCArICcvJyxcclxuICAgICAgICAgICAgJ1VzZXItQWdlbnQnOiAnTW96aWxsYS81LjAgKFdpbmRvd3MgTlQgMTAuMDsgV2luNjQ7IHg2NCkgQXBwbGVXZWJLaXQvNTM3LjM2IChLSFRNTCwgbGlrZSBHZWNrbykgQ2hyb21lLzEyMC4wLjAuMCBTYWZhcmkvNTM3LjM2JyxcclxuICAgICAgICB9O1xyXG4gICAgfSxcclxufTtcclxuIl0sCiAgIm1hcHBpbmdzIjogIjtBQUFBLElBQU0sV0FBVztBQUVqQixJQUFNLFFBQVEsQ0FBQyxPQUFPLElBQUksUUFBUSxhQUFXLFdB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
