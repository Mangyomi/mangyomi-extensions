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
    const html = await fetchPage(url);
    const regexResult = extractPagesViaRegexClustering(html);
    if (regexResult.length > 3) {
      return regexResult;
    }
    const domResult = extractPagesViaDom(html);
    if (domResult.length > regexResult.length) {
      return domResult;
    }
    return regexResult;
  },
  getImageHeaders() {
    return {
      "Referer": BASE_URL + "/",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    };
  }
};
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vc291cmNlcy9hc3VyYWNvbWljL3NvdXJjZS5qcyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiY29uc3QgQkFTRV9VUkwgPSAnaHR0cHM6Ly9hc3VyYWNvbWljLm5ldCc7XHJcblxyXG5jb25zdCBkZWxheSA9IChtcykgPT4gbmV3IFByb21pc2UocmVzb2x2ZSA9PiBzZXRUaW1lb3V0KHJlc29sdmUsIG1zKSk7XHJcblxyXG5sZXQgbGFzdFJlcXVlc3RUaW1lID0gMDtcclxuY29uc3QgTUlOX1JFUVVFU1RfSU5URVJWQUwgPSA1MDA7XHJcblxyXG5hc3luYyBmdW5jdGlvbiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzID0gMikge1xyXG4gICAgY29uc3Qgbm93ID0gRGF0ZS5ub3coKTtcclxuICAgIGNvbnN0IHRpbWVTaW5jZUxhc3QgPSBub3cgLSBsYXN0UmVxdWVzdFRpbWU7XHJcbiAgICBpZiAodGltZVNpbmNlTGFzdCA8IE1JTl9SRVFVRVNUX0lOVEVSVkFMKSB7XHJcbiAgICAgICAgYXdhaXQgZGVsYXkoTUlOX1JFUVVFU1RfSU5URVJWQUwgLSB0aW1lU2luY2VMYXN0KTtcclxuICAgIH1cclxuICAgIGxhc3RSZXF1ZXN0VGltZSA9IERhdGUubm93KCk7XHJcblxyXG4gICAgdHJ5IHtcclxuICAgICAgICBjb25zdCByZXNwb25zZSA9IGF3YWl0IGZldGNoKHVybCwge1xyXG4gICAgICAgICAgICBoZWFkZXJzOiB7XHJcbiAgICAgICAgICAgICAgICAnVXNlci1BZ2VudCc6ICdNb3ppbGxhLzUuMCAoV2luZG93cyBOVCAxMC4wOyBXaW42NDsgeDY0KSBBcHBsZVdlYktpdC81MzcuMzYgKEtIVE1MLCBsaWtlIEdlY2tvKSBDaHJvbWUvMTIwLjAuMC4wIFNhZmFyaS81MzcuMzYnLFxyXG4gICAgICAgICAgICAgICAgJ0FjY2VwdCc6ICd0ZXh0L2h0bWwsYXBwbGljYXRpb24veGh0bWwreG1sLGFwcGxpY2F0aW9uL3htbDtxPTAuOSxpbWFnZS93ZWJwLCovKjtxPTAuOCcsXHJcbiAgICAgICAgICAgICAgICAnQWNjZXB0LUxhbmd1YWdlJzogJ2VuLVVTLGVuO3E9MC41JyxcclxuICAgICAgICAgICAgICAgICdSZWZlcmVyJzogQkFTRV9VUkwgKyAnLycsXHJcbiAgICAgICAgICAgIH0sXHJcbiAgICAgICAgfSk7XHJcblxyXG4gICAgICAgIGlmIChyZXNwb25zZS5zdGF0dXMgPT09IDQyOSkge1xyXG4gICAgICAgICAgICBpZiAocmV0cmllcyA+IDApIHtcclxuICAgICAgICAgICAgICAgIGF3YWl0IGRlbGF5KDIwMDAgKyBNYXRoLnJhbmRvbSgpICogMTAwMCk7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gZmV0Y2hQYWdlKHVybCwgcmV0cmllcyAtIDEpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcignSFRUUCA0Mjk6IFRvbyBNYW55IFJlcXVlc3RzJyk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBpZiAoIXJlc3BvbnNlLm9rKSB7XHJcbiAgICAgICAgICAgIHRocm93IG5ldyBFcnJvcihgSFRUUCAke3Jlc3BvbnNlLnN0YXR1c306ICR7cmVzcG9uc2Uuc3RhdHVzVGV4dH0gZmV0Y2hpbmcgJHt1cmx9YCk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICByZXR1cm4gcmVzcG9uc2UudGV4dCgpO1xyXG4gICAgfSBjYXRjaCAoZXJyb3IpIHtcclxuICAgICAgICBpZiAoZXJyb3IuY2F1c2UgJiYgKGVycm9yLmNhdXNlLmNvZGUgPT09ICdFQ09OTlJFU0VUJyB8fCBlcnJvci5jYXVzZS5jb2RlID09PSAnRVRJTUVET1VUJykpIHtcclxuICAgICAgICAgICAgaWYgKHJldHJpZXMgPiAwKSB7XHJcbiAgICAgICAgICAgICAgICBhd2FpdCBkZWxheSgxMDAwKTtcclxuICAgICAgICAgICAgICAgIHJldHVybiBmZXRjaFBhZ2UodXJsLCByZXRyaWVzIC0gMSk7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICB9XHJcbiAgICAgICAgdGhyb3cgZXJyb3I7XHJcbiAgICB9XHJcbn1cclxuXHJcbmZ1bmN0aW9uIHBhcnNlSFRNTERvYyhodG1sKSB7XHJcbiAgICBjb25zdCBnbG9iYWxQYXJzZUhUTUwgPSB0eXBlb2YgcGFyc2VIVE1MICE9PSAndW5kZWZpbmVkJyA/IHBhcnNlSFRNTCA6IG51bGw7XHJcbiAgICBpZiAoZ2xvYmFsUGFyc2VIVE1MKSB7XHJcbiAgICAgICAgcmV0dXJuIGdsb2JhbFBhcnNlSFRNTChodG1sKTtcclxuICAgIH1cclxuICAgIGNvbnN0IHBhcnNlciA9IG5ldyBET01QYXJzZXIoKTtcclxuICAgIHJldHVybiBwYXJzZXIucGFyc2VGcm9tU3RyaW5nKGh0bWwsICd0ZXh0L2h0bWwnKTtcclxufVxyXG5cclxuZnVuY3Rpb24gcGFyc2VNYW5nYUxpc3QoZG9jKSB7XHJcbiAgICBjb25zdCBpdGVtcyA9IFtdO1xyXG4gICAgY29uc3Qgc2VlbklkcyA9IG5ldyBTZXQoKTtcclxuICAgIGNvbnN0IG1hbmdhTGlua3MgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnYVtocmVmKj1cInNlcmllcy9cIl0nKTtcclxuXHJcbiAgICBmb3IgKGNvbnN0IGxpbmsgb2YgbWFuZ2FMaW5rcykge1xyXG4gICAgICAgIHRyeSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGhyZWYgPSBsaW5rLmdldEF0dHJpYnV0ZSgnaHJlZicpIHx8ICcnO1xyXG4gICAgICAgICAgICBjb25zdCBtYXRjaCA9IGhyZWYubWF0Y2goL3Nlcmllc1xcLyhbYS16MC05XVthLXowLTktXSpbYS16MC05XSkkL2kpO1xyXG4gICAgICAgICAgICBpZiAoIW1hdGNoKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGlkID0gbWF0Y2hbMV07XHJcbiAgICAgICAgICAgIGlmIChzZWVuSWRzLmhhcyhpZCkpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgaW1nID0gbGluay5xdWVyeVNlbGVjdG9yKCdpbWcnKTtcclxuICAgICAgICAgICAgaWYgKCFpbWcpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgbGV0IGNvdmVyVXJsID0gaW1nLmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgaW1nLmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCAnJztcclxuICAgICAgICAgICAgaWYgKCFjb3ZlclVybCkgY29udGludWU7XHJcbiAgICAgICAgICAgIGlmIChjb3ZlclVybC5zdGFydHNXaXRoKCcvLycpKSBjb3ZlclVybCA9ICdodHRwczonICsgY292ZXJVcmw7XHJcbiAgICAgICAgICAgIGVsc2UgaWYgKCFjb3ZlclVybC5zdGFydHNXaXRoKCdodHRwJykpIGNvdmVyVXJsID0gQkFTRV9VUkwgKyAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLycpID8gJycgOiAnLycpICsgY292ZXJVcmw7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBzcGFucyA9IGxpbmsucXVlcnlTZWxlY3RvckFsbCgnc3BhbicpO1xyXG4gICAgICAgICAgICBsZXQgdGl0bGUgPSAnJztcclxuXHJcbiAgICAgICAgICAgIGZvciAoY29uc3Qgc3BhbiBvZiBzcGFucykge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgY2xhc3NOYW1lID0gc3Bhbi5jbGFzc05hbWUgfHwgJyc7XHJcbiAgICAgICAgICAgICAgICBpZiAoY2xhc3NOYW1lLmluY2x1ZGVzKCdmb250LWJvbGQnKSAmJiBjbGFzc05hbWUuaW5jbHVkZXMoJ2Jsb2NrJykpIHtcclxuICAgICAgICAgICAgICAgICAgICB0aXRsZSA9IHNwYW4udGV4dENvbnRlbnQ/LnRyaW0oKSB8fCAnJztcclxuICAgICAgICAgICAgICAgICAgICBicmVhaztcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgaWYgKCF0aXRsZSkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgdGl0bGVTcGFuID0gbGluay5xdWVyeVNlbGVjdG9yKCdzcGFuW2NsYXNzKj1cImZvbnQtYm9sZFwiXScpO1xyXG4gICAgICAgICAgICAgICAgaWYgKHRpdGxlU3Bhbikge1xyXG4gICAgICAgICAgICAgICAgICAgIHRpdGxlID0gdGl0bGVTcGFuLnRleHRDb250ZW50Py50cmltKCkgfHwgJyc7XHJcbiAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgIH1cclxuXHJcbiAgICAgICAgICAgIGlmICghdGl0bGUgfHwgdGl0bGUubGVuZ3RoIDwgMikgY29udGludWU7XHJcbiAgICAgICAgICAgIGlmICh0aXRsZS50b0xvd2VyQ2FzZSgpLm1hdGNoKC9eKGhvbWV8Ym9va21hcmtzfGNvbWljc3xsb2dpbnxyZWNydWl0bWVudHxwb3B1bGFyKSQvKSkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBzZWVuSWRzLmFkZChpZCk7XHJcblxyXG4gICAgICAgICAgICBpdGVtcy5wdXNoKHtcclxuICAgICAgICAgICAgICAgIGlkLFxyXG4gICAgICAgICAgICAgICAgdGl0bGUsXHJcbiAgICAgICAgICAgICAgICBjb3ZlclVybCxcclxuICAgICAgICAgICAgICAgIHVybDogaHJlZi5zdGFydHNXaXRoKCdodHRwJykgPyBocmVmIDogQkFTRV9VUkwgKyAoaHJlZi5zdGFydHNXaXRoKCcvJykgPyAnJyA6ICcvJykgKyBocmVmLFxyXG4gICAgICAgICAgICB9KTtcclxuICAgICAgICB9IGNhdGNoIChlKSB7XHJcbiAgICAgICAgICAgIGNvbnNvbGUuZXJyb3IoJ0Vycm9yIHBhcnNpbmcgbWFuZ2EgaXRlbTonLCBlKTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgcmV0dXJuIGl0ZW1zO1xyXG59XHJcblxyXG5mdW5jdGlvbiBwYXJzZUxhdGVzdE1hbmdhKGRvYykge1xyXG4gICAgY29uc3QgaXRlbXMgPSBbXTtcclxuICAgIGNvbnN0IHNlZW5JZHMgPSBuZXcgU2V0KCk7XHJcbiAgICBjb25zdCBpdGVtR3JpZHMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnZGl2LmdyaWQnKTtcclxuXHJcbiAgICBmb3IgKGNvbnN0IGdyaWQgb2YgaXRlbUdyaWRzKSB7XHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgaW1nTGluayA9IGdyaWQucXVlcnlTZWxlY3RvcignYVtocmVmKj1cIi9zZXJpZXMvXCJdIGltZycpID8gZ3JpZC5xdWVyeVNlbGVjdG9yKCdhW2hyZWYqPVwiL3Nlcmllcy9cIl0nKSA6IG51bGw7XHJcbiAgICAgICAgICAgIGlmICghaW1nTGluaykgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBzZXJpZXNMaW5rcyA9IGdyaWQucXVlcnlTZWxlY3RvckFsbCgnYVtocmVmKj1cIi9zZXJpZXMvXCJdJyk7XHJcbiAgICAgICAgICAgIGxldCB0aXRsZUxpbmsgPSBudWxsO1xyXG5cclxuICAgICAgICAgICAgZm9yIChjb25zdCBsaW5rIG9mIHNlcmllc0xpbmtzKSB7XHJcbiAgICAgICAgICAgICAgICBpZiAobGluayAhPT0gaW1nTGluayAmJiBsaW5rLnRleHRDb250ZW50LnRyaW0oKS5sZW5ndGggPiAwKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgdGl0bGVMaW5rID0gbGluaztcclxuICAgICAgICAgICAgICAgICAgICBicmVhaztcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgfVxyXG5cclxuICAgICAgICAgICAgaWYgKCF0aXRsZUxpbmspIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgY29uc3QgaHJlZiA9IHRpdGxlTGluay5nZXRBdHRyaWJ1dGUoJ2hyZWYnKSB8fCAnJztcclxuICAgICAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9cXC9zZXJpZXNcXC8oW2EtejAtOV1bYS16MC05LV0qW2EtejAtOV0pJC9pKTtcclxuICAgICAgICAgICAgaWYgKCFtYXRjaCkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBpZCA9IG1hdGNoWzFdO1xyXG4gICAgICAgICAgICBpZiAoc2Vlbklkcy5oYXMoaWQpKSBjb250aW51ZTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IHRpdGxlID0gdGl0bGVMaW5rLnRleHRDb250ZW50LnRyaW0oKTtcclxuICAgICAgICAgICAgaWYgKCF0aXRsZSkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBpbWcgPSBpbWdMaW5rLnF1ZXJ5U2VsZWN0b3IoJ2ltZycpO1xyXG4gICAgICAgICAgICBsZXQgY292ZXJVcmwgPSBpbWcgPyAoaW1nLmdldEF0dHJpYnV0ZSgnc3JjJykgfHwgaW1nLmdldEF0dHJpYnV0ZSgnZGF0YS1zcmMnKSB8fCAnJykgOiAnJztcclxuICAgICAgICAgICAgaWYgKGNvdmVyVXJsLnN0YXJ0c1dpdGgoJy8vJykpIGNvdmVyVXJsID0gJ2h0dHBzOicgKyBjb3ZlclVybDtcclxuICAgICAgICAgICAgZWxzZSBpZiAoY292ZXJVcmwgJiYgIWNvdmVyVXJsLnN0YXJ0c1dpdGgoJ2h0dHAnKSkgY292ZXJVcmwgPSBCQVNFX1VSTCArIChjb3ZlclVybC5zdGFydHNXaXRoKCcvJykgPyAnJyA6ICcvJykgKyBjb3ZlclVybDtcclxuXHJcbiAgICAgICAgICAgIHNlZW5JZHMuYWRkKGlkKTtcclxuICAgICAgICAgICAgaXRlbXMucHVzaCh7XHJcbiAgICAgICAgICAgICAgICBpZCxcclxuICAgICAgICAgICAgICAgIHRpdGxlLFxyXG4gICAgICAgICAgICAgICAgY292ZXJVcmwsXHJcbiAgICAgICAgICAgICAgICB1cmw6IGhyZWYuc3RhcnRzV2l0aCgnaHR0cCcpID8gaHJlZiA6IEJBU0VfVVJMICsgKGhyZWYuc3RhcnRzV2l0aCgnLycpID8gJycgOiAnLycpICsgaHJlZixcclxuICAgICAgICAgICAgfSk7XHJcblxyXG4gICAgICAgIH0gY2F0Y2ggKGUpIHtcclxuICAgICAgICAgICAgY29uc29sZS5lcnJvcignRXJyb3IgcGFyc2luZyBsYXRlc3QgbWFuZ2EgaXRlbTonLCBlKTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgcmV0dXJuIGl0ZW1zO1xyXG59XHJcblxyXG5mdW5jdGlvbiBoYXNOZXh0UGFnZShkb2MsIGN1cnJlbnRQYWdlKSB7XHJcbiAgICBjb25zdCBuZXh0TGlua3MgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnYVtocmVmKj1cInBhZ2U9XCJdJyk7XHJcbiAgICBmb3IgKGNvbnN0IGxpbmsgb2YgbmV4dExpbmtzKSB7XHJcbiAgICAgICAgY29uc3QgaHJlZiA9IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcbiAgICAgICAgY29uc3QgbWF0Y2ggPSBocmVmLm1hdGNoKC9wYWdlPShcXGQrKS8pO1xyXG4gICAgICAgIGlmIChtYXRjaCAmJiBwYXJzZUludChtYXRjaFsxXSkgPiBjdXJyZW50UGFnZSkge1xyXG4gICAgICAgICAgICByZXR1cm4gdHJ1ZTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgY29uc3QgYnV0dG9ucyA9IEFycmF5LmZyb20oZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJ2EsIGJ1dHRvbicpKTtcclxuICAgIGZvciAoY29uc3QgYnRuIG9mIGJ1dHRvbnMpIHtcclxuICAgICAgICBjb25zdCB0ZXh0ID0gYnRuLnRleHRDb250ZW50Py50cmltKCkudG9Mb3dlckNhc2UoKSB8fCAnJztcclxuICAgICAgICBpZiAodGV4dCA9PT0gJ25leHQnIHx8IHRleHQuaW5jbHVkZXMoJ1x1MDBCQicpIHx8IHRleHQuaW5jbHVkZXMoJ25leHQnKSkge1xyXG4gICAgICAgICAgICBpZiAoYnRuLmRpc2FibGVkKSByZXR1cm4gZmFsc2U7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBzdHlsZSA9IGJ0bi5nZXRBdHRyaWJ1dGUoJ3N0eWxlJykgfHwgJyc7XHJcbiAgICAgICAgICAgIGNvbnN0IGNsYXNzTmFtZSA9IGJ0bi5nZXRBdHRyaWJ1dGUoJ2NsYXNzJykgfHwgJyc7XHJcblxyXG4gICAgICAgICAgICBpZiAoc3R5bGUuaW5jbHVkZXMoJ2Rpc3BsYXk6bm9uZScpIHx8IHN0eWxlLmluY2x1ZGVzKCdkaXNwbGF5OiBub25lJykpIHJldHVybiBmYWxzZTtcclxuICAgICAgICAgICAgaWYgKHN0eWxlLmluY2x1ZGVzKCdwb2ludGVyLWV2ZW50czpub25lJykgfHwgc3R5bGUuaW5jbHVkZXMoJ3BvaW50ZXItZXZlbnRzOiBub25lJykpIHJldHVybiBmYWxzZTtcclxuICAgICAgICAgICAgaWYgKGNsYXNzTmFtZS5pbmNsdWRlcygnZGlzYWJsZWQnKSB8fCBjbGFzc05hbWUuaW5jbHVkZXMoJ29wYWNpdHktNTAnKSkgcmV0dXJuIGZhbHNlO1xyXG5cclxuICAgICAgICAgICAgcmV0dXJuIHRydWU7XHJcbiAgICAgICAgfVxyXG4gICAgfVxyXG5cclxuICAgIGNvbnN0IGhvbWVwYWdlTmV4dCA9IGRvYy5xdWVyeVNlbGVjdG9yKGBhW2hyZWY9XCIvcGFnZS8ke2N1cnJlbnRQYWdlICsgMX1cIl1gKTtcclxuICAgIGlmIChob21lcGFnZU5leHQpIHJldHVybiB0cnVlO1xyXG5cclxuICAgIHJldHVybiBmYWxzZTtcclxufVxyXG5cclxuZnVuY3Rpb24gZXh0cmFjdFBhZ2VzVmlhUmVnZXhDbHVzdGVyaW5nKGh0bWwpIHtcclxuICAgIGNvbnN0IHJlZ2V4ID0gL2h0dHBzPzpcXFxcP1xcLz9cXFxcP1xcLz9bXlwiJ1xcc1xcXFxdK1xcLig/OndlYnB8anBnfHBuZ3xqcGVnKS9naTtcclxuICAgIGNvbnN0IG1hdGNoZXMgPSBodG1sLm1hdGNoKHJlZ2V4KSB8fCBbXTtcclxuXHJcbiAgICBjb25zdCBpdGVtcyA9IFtdO1xyXG4gICAgY29uc3Qgc2VlbiA9IG5ldyBTZXQoKTtcclxuXHJcbiAgICBtYXRjaGVzLmZvckVhY2gobSA9PiB7XHJcbiAgICAgICAgbGV0IHNyYyA9IG0ucmVwbGFjZSgvXFxcXC9nLCAnJyk7XHJcbiAgICAgICAgaWYgKHNyYy5zdGFydHNXaXRoKCcvLycpKSBzcmMgPSAnaHR0cHM6JyArIHNyYztcclxuICAgICAgICBpZiAoIXNyYy5zdGFydHNXaXRoKCdodHRwJykpIHJldHVybjtcclxuICAgICAgICBpZiAoIXNyYy5pbmNsdWRlcygnZ2cuYXN1cmFjb21pYy5uZXQnKSAmJiAhc3JjLmluY2x1ZGVzKCdzdG9yYWdlJykpIHJldHVybjtcclxuICAgICAgICBpZiAoc3JjLmluY2x1ZGVzKCdsb2dvJykgfHwgc3JjLmluY2x1ZGVzKCdhdmF0YXInKSB8fCBzcmMuaW5jbHVkZXMoJ2ljb24nKSB8fCBzcmMuaW5jbHVkZXMoJ2Jhbm5lcicpKSByZXR1cm47XHJcblxyXG4gICAgICAgIGlmIChzZWVuLmhhcyhzcmMpKSByZXR1cm47XHJcbiAgICAgICAgc2Vlbi5hZGQoc3JjKTtcclxuXHJcbiAgICAgICAgY29uc3QgaWRNYXRjaCA9IHNyYy5tYXRjaCgvXFwvbWVkaWFcXC8oXFxkKylcXC8vKTtcclxuICAgICAgICBjb25zdCBtZWRpYUlkID0gaWRNYXRjaCA/IHBhcnNlSW50KGlkTWF0Y2hbMV0sIDEwKSA6IDA7XHJcblxyXG4gICAgICAgIGlmIChtZWRpYUlkID09PSAwKSByZXR1cm47XHJcblxyXG4gICAgICAgIGxldCBmaWxlbmFtZSA9IHNyYy5zcGxpdCgnLycpLnBvcCgpLnNwbGl0KCcuJylbMF07XHJcbiAgICAgICAgZmlsZW5hbWUgPSBmaWxlbmFtZS5yZXBsYWNlKC8tb3B0aW1pemVkJC8sICcnKS5yZXBsYWNlKC9fcmVzdWx0LW9wdGltaXplZCQvLCAnJyk7XHJcblxyXG4gICAgICAgIGNvbnN0IHBhZ2VOdW1NYXRjaCA9IGZpbGVuYW1lLm1hdGNoKC9eKFxcZCspLyk7XHJcbiAgICAgICAgY29uc3QgcGFnZU51bSA9IHBhZ2VOdW1NYXRjaCA/IHBhcnNlSW50KHBhZ2VOdW1NYXRjaFsxXSwgMTApIDogbnVsbDtcclxuXHJcbiAgICAgICAgaXRlbXMucHVzaCh7IHNyYywgbWVkaWFJZCwgcGFnZU51bSB9KTtcclxuICAgIH0pO1xyXG5cclxuICAgIGlmIChpdGVtcy5sZW5ndGggPT09IDApIHJldHVybiBbXTtcclxuXHJcbiAgICBjb25zdCBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUgPSBpdGVtcy5maWx0ZXIoaXRlbSA9PiBpdGVtLnBhZ2VOdW0gIT09IG51bGwpO1xyXG5cclxuICAgIGlmIChwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUubGVuZ3RoID49IDUpIHtcclxuICAgICAgICBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUuc29ydCgoYSwgYikgPT4gYS5tZWRpYUlkIC0gYi5tZWRpYUlkKTtcclxuXHJcbiAgICAgICAgY29uc3QgY2x1c3RlcnMgPSBbXTtcclxuICAgICAgICBsZXQgY3VycmVudENsdXN0ZXIgPSBbcGFnZXNXaXRoTnVtZXJpY0ZpbGVuYW1lWzBdXTtcclxuICAgICAgICBjb25zdCBSRUxBWEVEX0dBUCA9IDEwMDtcclxuXHJcbiAgICAgICAgZm9yIChsZXQgaSA9IDE7IGkgPCBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWUubGVuZ3RoOyBpKyspIHtcclxuICAgICAgICAgICAgY29uc3QgcHJldiA9IHBhZ2VzV2l0aE51bWVyaWNGaWxlbmFtZVtpIC0gMV07XHJcbiAgICAgICAgICAgIGNvbnN0IGN1cnIgPSBwYWdlc1dpdGhOdW1lcmljRmlsZW5hbWVbaV07XHJcblxyXG4gICAgICAgICAgICBpZiAoY3Vyci5tZWRpYUlkIC0gcHJldi5tZWRpYUlkIDw9IFJFTEFYRURfR0FQKSB7XHJcbiAgICAgICAgICAgICAgICBjdXJyZW50Q2x1c3Rlci5wdXNoKGN1cnIpO1xyXG4gICAgICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICAgICAgY2x1c3RlcnMucHVzaChjdXJyZW50Q2x1c3Rlcik7XHJcbiAgICAgICAgICAgICAgICBjdXJyZW50Q2x1c3RlciA9IFtjdXJyXTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgIH1cclxuICAgICAgICBjbHVzdGVycy5wdXNoKGN1cnJlbnRDbHVzdGVyKTtcclxuXHJcbiAgICAgICAgbGV0IGJlc3RDbHVzdGVyID0gY2x1c3RlcnNbMF07XHJcbiAgICAgICAgbGV0IGJlc3RVbmlxdWVQYWdlcyA9IG5ldyBTZXQoY2x1c3RlcnNbMF0ubWFwKHAgPT4gcC5wYWdlTnVtKSkuc2l6ZTtcclxuXHJcbiAgICAgICAgZm9yIChjb25zdCBjbHVzdGVyIG9mIGNsdXN0ZXJzKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHVuaXF1ZVBhZ2VzID0gbmV3IFNldChjbHVzdGVyLm1hcChwID0+IHAucGFnZU51bSkpLnNpemU7XHJcbiAgICAgICAgICAgIGlmICh1bmlxdWVQYWdlcyA+IGJlc3RVbmlxdWVQYWdlcykge1xyXG4gICAgICAgICAgICAgICAgYmVzdENsdXN0ZXIgPSBjbHVzdGVyO1xyXG4gICAgICAgICAgICAgICAgYmVzdFVuaXF1ZVBhZ2VzID0gdW5pcXVlUGFnZXM7XHJcbiAgICAgICAgICAgIH1cclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGJlc3RDbHVzdGVyLnNvcnQoKGEsIGIpID0+IGEucGFnZU51bSAtIGIucGFnZU51bSk7XHJcblxyXG4gICAgICAgIGNvbnN0IHNlZW5QYWdlTnVtcyA9IG5ldyBTZXQoKTtcclxuICAgICAgICBjb25zdCB1bmlxdWVQYWdlcyA9IFtdO1xyXG4gICAgICAgIGZvciAoY29uc3QgcGFnZSBvZiBiZXN0Q2x1c3Rlcikge1xyXG4gICAgICAgICAgICBpZiAoIXNlZW5QYWdlTnVtcy5oYXMocGFnZS5wYWdlTnVtKSkge1xyXG4gICAgICAgICAgICAgICAgc2VlblBhZ2VOdW1zLmFkZChwYWdlLnBhZ2VOdW0pO1xyXG4gICAgICAgICAgICAgICAgdW5pcXVlUGFnZXMucHVzaChwYWdlKTtcclxuICAgICAgICAgICAgfVxyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIHVuaXF1ZVBhZ2VzLm1hcChwID0+IHAuc3JjKTtcclxuICAgIH1cclxuXHJcbiAgICBpdGVtcy5zb3J0KChhLCBiKSA9PiBhLm1lZGlhSWQgLSBiLm1lZGlhSWQpO1xyXG5cclxuICAgIGNvbnN0IGNsdXN0ZXJzID0gW107XHJcbiAgICBsZXQgY3VycmVudENsdXN0ZXIgPSBbaXRlbXNbMF1dO1xyXG4gICAgY29uc3QgR0FQX1RPTEVSQU5DRSA9IDE7XHJcblxyXG4gICAgZm9yIChsZXQgaSA9IDE7IGkgPCBpdGVtcy5sZW5ndGg7IGkrKykge1xyXG4gICAgICAgIGNvbnN0IHByZXYgPSBpdGVtc1tpIC0gMV07XHJcbiAgICAgICAgY29uc3QgY3VyciA9IGl0ZW1zW2ldO1xyXG5cclxuICAgICAgICBpZiAoY3Vyci5tZWRpYUlkIC0gcHJldi5tZWRpYUlkIDw9IEdBUF9UT0xFUkFOQ0UpIHtcclxuICAgICAgICAgICAgY3VycmVudENsdXN0ZXIucHVzaChjdXJyKTtcclxuICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICBjbHVzdGVycy5wdXNoKGN1cnJlbnRDbHVzdGVyKTtcclxuICAgICAgICAgICAgY3VycmVudENsdXN0ZXIgPSBbY3Vycl07XHJcbiAgICAgICAgfVxyXG4gICAgfVxyXG4gICAgY2x1c3RlcnMucHVzaChjdXJyZW50Q2x1c3Rlcik7XHJcblxyXG4gICAgbGV0IG1haW5DbHVzdGVyID0gY2x1c3RlcnNbMF07XHJcbiAgICBmb3IgKGNvbnN0IGNsdXN0ZXIgb2YgY2x1c3RlcnMpIHtcclxuICAgICAgICBpZiAoY2x1c3Rlci5sZW5ndGggPiBtYWluQ2x1c3Rlci5sZW5ndGgpIHtcclxuICAgICAgICAgICAgbWFpbkNsdXN0ZXIgPSBjbHVzdGVyO1xyXG4gICAgICAgIH1cclxuICAgIH1cclxuXHJcbiAgICBjb25zdCB1c2VOdW1lcmljU29ydCA9IG1haW5DbHVzdGVyLmV2ZXJ5KGl0ZW0gPT4gaXRlbS5wYWdlTnVtICE9PSBudWxsKTtcclxuXHJcbiAgICBpZiAodXNlTnVtZXJpY1NvcnQpIHtcclxuICAgICAgICBtYWluQ2x1c3Rlci5zb3J0KChhLCBiKSA9PiBhLnBhZ2VOdW0gLSBiLnBhZ2VOdW0pO1xyXG4gICAgfSBlbHNlIHtcclxuICAgICAgICBtYWluQ2x1c3Rlci5zb3J0KChhLCBiKSA9PiBhLm1lZGlhSWQgLSBiLm1lZGlhSWQpO1xyXG4gICAgfVxyXG5cclxuICAgIHJldHVybiBtYWluQ2x1c3Rlci5tYXAocCA9PiBwLnNyYyk7XHJcbn1cclxuXHJcbmZ1bmN0aW9uIGV4dHJhY3RQYWdlc1ZpYURvbShodG1sKSB7XHJcbiAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcbiAgICBjb25zdCBwYWdlcyA9IFtdO1xyXG4gICAgY29uc3QgYWxsSW1hZ2VzID0gZG9jLnF1ZXJ5U2VsZWN0b3JBbGwoJ2ltZycpO1xyXG5cclxuICAgIGZvciAoY29uc3QgaW1nIG9mIGFsbEltYWdlcykge1xyXG4gICAgICAgIGNvbnN0IGFsdCA9IGltZy5nZXRBdHRyaWJ1dGUoJ2FsdCcpIHx8ICcnO1xyXG4gICAgICAgIGNvbnN0IHBhZ2VNYXRjaCA9IGFsdC5tYXRjaCgvY2hhcHRlclxccytwYWdlXFxzKyhcXGQrKS9pKTtcclxuXHJcbiAgICAgICAgaWYgKHBhZ2VNYXRjaCkge1xyXG4gICAgICAgICAgICBjb25zdCBwYWdlTnVtID0gcGFyc2VJbnQocGFnZU1hdGNoWzFdLCAxMCk7XHJcbiAgICAgICAgICAgIGxldCBzcmMgPSBpbWcuZ2V0QXR0cmlidXRlKCdzcmMnKSB8fCBpbWcuZ2V0QXR0cmlidXRlKCdkYXRhLXNyYycpIHx8ICcnO1xyXG5cclxuICAgICAgICAgICAgaWYgKCFzcmMpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgaWYgKHNyYy5zdGFydHNXaXRoKCcvLycpKSBzcmMgPSAnaHR0cHM6JyArIHNyYztcclxuICAgICAgICAgICAgZWxzZSBpZiAoIXNyYy5zdGFydHNXaXRoKCdodHRwJykpIHNyYyA9IEJBU0VfVVJMICsgKHNyYy5zdGFydHNXaXRoKCcvJykgPyAnJyA6ICcvJykgKyBzcmM7XHJcblxyXG4gICAgICAgICAgICBpZiAoIXNyYy5pbmNsdWRlcygnZ2cuYXN1cmFjb21pYy5uZXQnKSAmJiAhc3JjLmluY2x1ZGVzKCdzdG9yYWdlJykpIGNvbnRpbnVlO1xyXG5cclxuICAgICAgICAgICAgcGFnZXMucHVzaCh7IHNyYywgcGFnZU51bSB9KTtcclxuICAgICAgICB9XHJcbiAgICB9XHJcblxyXG4gICAgcGFnZXMuc29ydCgoYSwgYikgPT4gYS5wYWdlTnVtIC0gYi5wYWdlTnVtKTtcclxuXHJcbiAgICByZXR1cm4gcGFnZXMubWFwKHAgPT4gcC5zcmMpO1xyXG59XHJcblxyXG5tb2R1bGUuZXhwb3J0cyA9IHtcclxuICAgIGFzeW5jIG5vcm1hbGl6ZVRhY2hpVVJMKHJhd0lkLCB0aXRsZSkge1xyXG4gICAgICAgIGlmICghdGl0bGUpIHJldHVybiByYXdJZDtcclxuXHJcbiAgICAgICAgdHJ5IHtcclxuICAgICAgICAgICAgY29uc3QgcmVzdWx0cyA9IGF3YWl0IHdpbmRvdy5fX0VYVEVOU0lPTl9FWFBPUlRTX18uc2VhcmNoTWFuZ2EodGl0bGUsIDEpO1xyXG4gICAgICAgICAgICBpZiAocmVzdWx0cyAmJiByZXN1bHRzLm1hbmdhICYmIHJlc3VsdHMubWFuZ2EubGVuZ3RoID4gMCkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcmVzb2x2ZWRJZCA9IHJlc3VsdHMubWFuZ2FbMF0uaWQ7XHJcbiAgICAgICAgICAgICAgICByZXR1cm4gcmVzb2x2ZWRJZDtcclxuICAgICAgICAgICAgfSBlbHNlIHtcclxuICAgICAgICAgICAgICAgIHJldHVybiBgW05PLVJFU1VMVFNdJHtyYXdJZH1gO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfSBjYXRjaCAoZSkge1xyXG4gICAgICAgICAgICByZXR1cm4gYFtFUlJPUi0ke2UubWVzc2FnZS5zdWJzdHJpbmcoMCwgMzApfV0ke3Jhd0lkfWA7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIHJldHVybiByYXdJZDtcclxuICAgIH0sXHJcblxyXG4gICAgZ2V0VGFjaGl5b21pU291cmNlTmFtZXMoKSB7XHJcbiAgICAgICAgcmV0dXJuIFtcclxuICAgICAgICAgICAgJ0FzdXJhU2NhbnMnLFxyXG4gICAgICAgICAgICAnQXN1cmEgU2NhbnMnLFxyXG4gICAgICAgICAgICAnQXN1cmFDb21pYycsXHJcbiAgICAgICAgICAgICdhc3VyYXNjYW5zJ1xyXG4gICAgICAgIF07XHJcbiAgICB9LFxyXG5cclxuICAgIGdldEltYWdlSGVhZGVycygpIHtcclxuICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICAnUmVmZXJlcic6IEJBU0VfVVJMICsgJy8nLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldFBvcHVsYXJNYW5nYShwYWdlKSB7XHJcbiAgICAgICAgY29uc3QgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcz9wYWdlPSR7cGFnZX0mb3JkZXI9cG9wdWxhcmA7XHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYyksXHJcbiAgICAgICAgICAgIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MsIHBhZ2UpLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldExhdGVzdE1hbmdhKHBhZ2UpIHtcclxuICAgICAgICBjb25zdCB1cmwgPSBwYWdlID09PSAxID8gYCR7QkFTRV9VUkx9L2AgOiBgJHtCQVNFX1VSTH0vcGFnZS8ke3BhZ2V9YDtcclxuICAgICAgICBjb25zdCBodG1sID0gYXdhaXQgZmV0Y2hQYWdlKHVybCk7XHJcbiAgICAgICAgY29uc3QgZG9jID0gcGFyc2VIVE1MRG9jKGh0bWwpO1xyXG5cclxuICAgICAgICByZXR1cm4ge1xyXG4gICAgICAgICAgICBtYW5nYTogcGFyc2VMYXRlc3RNYW5nYShkb2MpLFxyXG4gICAgICAgICAgICBoYXNOZXh0UGFnZTogaGFzTmV4dFBhZ2UoZG9jLCBwYWdlKSxcclxuICAgICAgICB9O1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBzZWFyY2hNYW5nYShxdWVyeSwgcGFnZSkge1xyXG4gICAgICAgIGNvbnN0IHVybCA9IGAke0JBU0VfVVJMfS9zZXJpZXM/cGFnZT0ke3BhZ2V9Jm5hbWU9JHtlbmNvZGVVUklDb21wb25lbnQocXVlcnkpfWA7XHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgbWFuZ2E6IHBhcnNlTWFuZ2FMaXN0KGRvYyksXHJcbiAgICAgICAgICAgIGhhc05leHRQYWdlOiBoYXNOZXh0UGFnZShkb2MsIHBhZ2UpLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldE1hbmdhRGV0YWlscyhtYW5nYUlkKSB7XHJcbiAgICAgICAgbGV0IHVybCA9IGAke0JBU0VfVVJMfS9zZXJpZXMvJHttYW5nYUlkfWA7XHJcbiAgICAgICAgaWYgKG1hbmdhSWQuc3RhcnRzV2l0aCgnaHR0cCcpKSB7XHJcbiAgICAgICAgICAgIHVybCA9IG1hbmdhSWQ7XHJcbiAgICAgICAgfSBlbHNlIGlmIChtYW5nYUlkLnN0YXJ0c1dpdGgoJy8nKSkge1xyXG4gICAgICAgICAgICBjb25zdCBzbHVnID0gbWFuZ2FJZC5zcGxpdCgnLycpLmZpbHRlcihCb29sZWFuKS5wb3AoKTtcclxuICAgICAgICAgICAgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke3NsdWd9YDtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuICAgICAgICBjb25zdCBkb2MgPSBwYXJzZUhUTUxEb2MoaHRtbCk7XHJcblxyXG4gICAgICAgIGxldCB0aXRsZSA9ICcnO1xyXG4gICAgICAgIGNvbnN0IHRpdGxlRWwgPSBkb2MucXVlcnlTZWxlY3Rvcignc3Bhbi50ZXh0LXhsLmZvbnQtYm9sZCcpO1xyXG4gICAgICAgIGlmICh0aXRsZUVsKSB7XHJcbiAgICAgICAgICAgIHRpdGxlID0gdGl0bGVFbC50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgaWYgKCF0aXRsZSkge1xyXG4gICAgICAgICAgICBjb25zdCBvZ1RpdGxlID0gZG9jLnF1ZXJ5U2VsZWN0b3IoJ21ldGFbcHJvcGVydHk9XCJvZzp0aXRsZVwiXScpO1xyXG4gICAgICAgICAgICBjb25zdCBvZ0NvbnRlbnQgPSBvZ1RpdGxlPy5nZXRBdHRyaWJ1dGUoJ2NvbnRlbnQnKSB8fCAnJztcclxuICAgICAgICAgICAgdGl0bGUgPSBvZ0NvbnRlbnQucmVwbGFjZSgvIC0gQXN1cmEgU2NhbnMkL2ksICcnKS50cmltKCkgfHwgbWFuZ2FJZDtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGxldCBjb3ZlclVybCA9ICcnO1xyXG4gICAgICAgIGNvbnN0IHBvc3RlckltZyA9IGRvYy5xdWVyeVNlbGVjdG9yKCdpbWdbYWx0PVwicG9zdGVyXCJdJyk7XHJcbiAgICAgICAgaWYgKHBvc3RlckltZykge1xyXG4gICAgICAgICAgICBjb3ZlclVybCA9IHBvc3RlckltZy5nZXRBdHRyaWJ1dGUoJ3NyYycpIHx8IHBvc3RlckltZy5nZXRBdHRyaWJ1dGUoJ2RhdGEtc3JjJykgfHwgJyc7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmICghY292ZXJVcmwpIHtcclxuICAgICAgICAgICAgY29uc3Qgb2dJbWFnZSA9IGRvYy5xdWVyeVNlbGVjdG9yKCdtZXRhW3Byb3BlcnR5PVwib2c6aW1hZ2VcIl0nKTtcclxuICAgICAgICAgICAgY292ZXJVcmwgPSBvZ0ltYWdlPy5nZXRBdHRyaWJ1dGUoJ2NvbnRlbnQnKSB8fCAnJztcclxuICAgICAgICB9XHJcbiAgICAgICAgaWYgKCFjb3ZlclVybCkge1xyXG4gICAgICAgICAgICBjb25zdCBpbWcgPSBkb2MucXVlcnlTZWxlY3RvcignaW1nW3NyYyo9XCJzdG9yYWdlXCJdJyk7XHJcbiAgICAgICAgICAgIGNvdmVyVXJsID0gaW1nPy5nZXRBdHRyaWJ1dGUoJ3NyYycpIHx8ICcnO1xyXG4gICAgICAgIH1cclxuICAgICAgICBpZiAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLy8nKSkgY292ZXJVcmwgPSAnaHR0cHM6JyArIGNvdmVyVXJsO1xyXG4gICAgICAgIGVsc2UgaWYgKGNvdmVyVXJsICYmICFjb3ZlclVybC5zdGFydHNXaXRoKCdodHRwJykpIGNvdmVyVXJsID0gQkFTRV9VUkwgKyAoY292ZXJVcmwuc3RhcnRzV2l0aCgnLycpID8gJycgOiAnLycpICsgY292ZXJVcmw7XHJcblxyXG4gICAgICAgIGxldCBkZXNjcmlwdGlvbiA9ICcnO1xyXG4gICAgICAgIGNvbnN0IGhlYWRlcnMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnaDMnKTtcclxuICAgICAgICBmb3IgKGNvbnN0IGggb2YgaGVhZGVycykge1xyXG4gICAgICAgICAgICBpZiAoaC50ZXh0Q29udGVudD8udG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnc3lub3BzaXMnKSkge1xyXG4gICAgICAgICAgICAgICAgY29uc3QgcGFyZW50ID0gaC5wYXJlbnRFbGVtZW50O1xyXG4gICAgICAgICAgICAgICAgaWYgKHBhcmVudCkge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHAgPSBwYXJlbnQucXVlcnlTZWxlY3RvcigncCcpO1xyXG4gICAgICAgICAgICAgICAgICAgIGlmIChwKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uID0gcC50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgICAgICAgICAgICAgICAgICBicmVhaztcclxuICAgICAgICAgICAgICAgICAgICB9XHJcbiAgICAgICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICAgICAgbGV0IG5leHQgPSBoLm5leHRFbGVtZW50U2libGluZztcclxuICAgICAgICAgICAgICAgIHdoaWxlIChuZXh0ICYmIG5leHQudGFnTmFtZSAhPT0gJ0gzJykge1xyXG4gICAgICAgICAgICAgICAgICAgIGNvbnN0IHRleHQgPSBuZXh0LnRleHRDb250ZW50Py50cmltKCk7XHJcbiAgICAgICAgICAgICAgICAgICAgaWYgKHRleHQgJiYgdGV4dC5sZW5ndGggPiAyMCAmJiAhdGV4dC50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKCdrZXl3b3JkcycpKSB7XHJcbiAgICAgICAgICAgICAgICAgICAgICAgIGRlc2NyaXB0aW9uID0gdGV4dDtcclxuICAgICAgICAgICAgICAgICAgICAgICAgYnJlYWs7XHJcbiAgICAgICAgICAgICAgICAgICAgfVxyXG4gICAgICAgICAgICAgICAgICAgIG5leHQgPSBuZXh0Lm5leHRFbGVtZW50U2libGluZztcclxuICAgICAgICAgICAgICAgIH1cclxuICAgICAgICAgICAgICAgIGJyZWFrO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGlmICghZGVzY3JpcHRpb24pIHtcclxuICAgICAgICAgICAgY29uc3QgbWV0YURlc2MgPSBkb2MucXVlcnlTZWxlY3RvcignbWV0YVtuYW1lPVwiZGVzY3JpcHRpb25cIl0nKTtcclxuICAgICAgICAgICAgZGVzY3JpcHRpb24gPSBtZXRhRGVzYz8uZ2V0QXR0cmlidXRlKCdjb250ZW50JykgfHwgJyc7XHJcbiAgICAgICAgfVxyXG4gICAgICAgIGRlc2NyaXB0aW9uID0gZGVzY3JpcHRpb24udHJpbSgpO1xyXG5cclxuICAgICAgICBjb25zdCBnZW5yZXMgPSBbXTtcclxuICAgICAgICBjb25zdCBnZW5yZUJ1dHRvbnMgPSBkb2MucXVlcnlTZWxlY3RvckFsbCgnYnV0dG9uJyk7XHJcbiAgICAgICAgZm9yIChjb25zdCBidG4gb2YgZ2VucmVCdXR0b25zKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGdlbnJlID0gYnRuLnRleHRDb250ZW50Py50cmltKCk7XHJcbiAgICAgICAgICAgIGlmIChnZW5yZSAmJiBnZW5yZS5sZW5ndGggPiAxICYmIGdlbnJlLmxlbmd0aCA8IDMwICYmXHJcbiAgICAgICAgICAgICAgICAhZ2VucmUudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnc3RhcnQnKSAmJlxyXG4gICAgICAgICAgICAgICAgIWdlbnJlLnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoJ2FkZCcpICYmXHJcbiAgICAgICAgICAgICAgICAhZ2VucmUudG9Mb3dlckNhc2UoKS5pbmNsdWRlcygnY2hhcHRlcicpICYmXHJcbiAgICAgICAgICAgICAgICAhZ2VucmVzLmluY2x1ZGVzKGdlbnJlKSkge1xyXG4gICAgICAgICAgICAgICAgZ2VucmVzLnB1c2goZ2VucmUpO1xyXG4gICAgICAgICAgICB9XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBsZXQgc3RhdHVzID0gJ3Vua25vd24nO1xyXG4gICAgICAgIGNvbnN0IHN0YXR1c0xhYmVsID0gQXJyYXkuZnJvbShkb2MucXVlcnlTZWxlY3RvckFsbCgnaDMnKSkuZmluZChlbCA9PiBlbC50ZXh0Q29udGVudD8udHJpbSgpID09PSAnU3RhdHVzJyk7XHJcbiAgICAgICAgaWYgKHN0YXR1c0xhYmVsICYmIHN0YXR1c0xhYmVsLm5leHRFbGVtZW50U2libGluZykge1xyXG4gICAgICAgICAgICBzdGF0dXMgPSBzdGF0dXNMYWJlbC5uZXh0RWxlbWVudFNpYmxpbmcudGV4dENvbnRlbnQ/LnRyaW0oKS50b0xvd2VyQ2FzZSgpIHx8ICd1bmtub3duJztcclxuICAgICAgICB9IGVsc2Uge1xyXG4gICAgICAgICAgICBjb25zdCBzdGF0dXNNYXRjaCA9IGh0bWwubWF0Y2goLz5cXHMqKE9uZ29pbmd8Q29tcGxldGVkfEhpYXR1c3xEcm9wcGVkKVxccyo8L2kpO1xyXG4gICAgICAgICAgICBpZiAoc3RhdHVzTWF0Y2gpIHN0YXR1cyA9IHN0YXR1c01hdGNoWzFdLnRvTG93ZXJDYXNlKCk7XHJcbiAgICAgICAgfVxyXG5cclxuICAgICAgICBsZXQgYXV0aG9yID0gJyc7XHJcbiAgICAgICAgY29uc3QgYXV0aG9yTGFiZWwgPSBBcnJheS5mcm9tKGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdoMycpKS5maW5kKGVsID0+IGVsLnRleHRDb250ZW50Py50cmltKCkgPT09ICdBdXRob3InKTtcclxuICAgICAgICBpZiAoYXV0aG9yTGFiZWwgJiYgYXV0aG9yTGFiZWwubmV4dEVsZW1lbnRTaWJsaW5nKSB7XHJcbiAgICAgICAgICAgIGF1dGhvciA9IGF1dGhvckxhYmVsLm5leHRFbGVtZW50U2libGluZy50ZXh0Q29udGVudD8udHJpbSgpIHx8ICcnO1xyXG4gICAgICAgIH0gZWxzZSB7XHJcbiAgICAgICAgICAgIGNvbnN0IGF1dGhvck1hdGNoID0gaHRtbC5tYXRjaCgvQXV0aG9yWzpcXHNdKyhbXjxcXG5dKykvaSk7XHJcbiAgICAgICAgICAgIGlmIChhdXRob3JNYXRjaCkgYXV0aG9yID0gYXV0aG9yTWF0Y2hbMV0udHJpbSgpO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgcmV0dXJuIHtcclxuICAgICAgICAgICAgaWQ6IG1hbmdhSWQsXHJcbiAgICAgICAgICAgIHRpdGxlLFxyXG4gICAgICAgICAgICBjb3ZlclVybCxcclxuICAgICAgICAgICAgYXV0aG9yOiBhdXRob3IgfHwgJ1Vua25vd24nLFxyXG4gICAgICAgICAgICBhcnRpc3Q6IGF1dGhvciB8fCAnVW5rbm93bicsXHJcbiAgICAgICAgICAgIGRlc2NyaXB0aW9uLFxyXG4gICAgICAgICAgICBzdGF0dXMsXHJcbiAgICAgICAgICAgIGdlbnJlcyxcclxuICAgICAgICAgICAgdXJsLFxyXG4gICAgICAgIH07XHJcbiAgICB9LFxyXG5cclxuICAgIGFzeW5jIGdldENoYXB0ZXJMaXN0KG1hbmdhSWQpIHtcclxuICAgICAgICBsZXQgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke21hbmdhSWR9YDtcclxuICAgICAgICBpZiAobWFuZ2FJZC5zdGFydHNXaXRoKCdodHRwJykpIHtcclxuICAgICAgICAgICAgdXJsID0gbWFuZ2FJZDtcclxuICAgICAgICB9IGVsc2UgaWYgKG1hbmdhSWQuc3RhcnRzV2l0aCgnLycpKSB7XHJcbiAgICAgICAgICAgIGNvbnN0IHNsdWcgPSBtYW5nYUlkLnNwbGl0KCcvJykuZmlsdGVyKEJvb2xlYW4pLnBvcCgpO1xyXG4gICAgICAgICAgICB1cmwgPSBgJHtCQVNFX1VSTH0vc2VyaWVzLyR7c2x1Z31gO1xyXG4gICAgICAgIH1cclxuXHJcbiAgICAgICAgY29uc3QgaHRtbCA9IGF3YWl0IGZldGNoUGFnZSh1cmwpO1xyXG4gICAgICAgIGNvbnN0IGRvYyA9IHBhcnNlSFRNTERvYyhodG1sKTtcclxuXHJcbiAgICAgICAgY29uc3QgY2hhcHRlcnMgPSBbXTtcclxuICAgICAgICBjb25zdCBzZWVuQ2hhcHRlcnMgPSBuZXcgU2V0KCk7XHJcblxyXG4gICAgICAgIGNvbnN0IGNoYXB0ZXJMaW5rcyA9IGRvYy5xdWVyeVNlbGVjdG9yQWxsKCdhW2hyZWYqPVwiL2NoYXB0ZXIvXCJdJyk7XHJcblxyXG4gICAgICAgIGZvciAoY29uc3QgbGluayBvZiBjaGFwdGVyTGlua3MpIHtcclxuICAgICAgICAgICAgY29uc3QgaHJlZiA9IGxpbmsuZ2V0QXR0cmlidXRlKCdocmVmJykgfHwgJyc7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyTWF0Y2ggPSBocmVmLm1hdGNoKC9cXC9jaGFwdGVyXFwvKFxcZCsoPzpcXC5cXGQrKT8pL2kpO1xyXG4gICAgICAgICAgICBpZiAoIWNoYXB0ZXJNYXRjaCkgY29udGludWU7XHJcblxyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyTnVtID0gY2hhcHRlck1hdGNoWzFdO1xyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyTnVtYmVyID0gcGFyc2VGbG9hdChjaGFwdGVyTnVtKTtcclxuXHJcbiAgICAgICAgICAgIGlmIChzZWVuQ2hhcHRlcnMuaGFzKGNoYXB0ZXJOdW1iZXIpKSBjb250aW51ZTtcclxuICAgICAgICAgICAgc2VlbkNoYXB0ZXJzLmFkZChjaGFwdGVyTnVtYmVyKTtcclxuXHJcbiAgICAgICAgICAgIGNvbnN0IGNoYXB0ZXJJZCA9IGAke21hbmdhSWR9L2NoYXB0ZXIvJHtjaGFwdGVyTnVtfWA7XHJcbiAgICAgICAgICAgIGxldCB0aXRsZSA9IGxpbmsudGV4dENvbnRlbnQ/LnRyaW0oKSB8fCBgQ2hhcHRlciAke2NoYXB0ZXJOdW1iZXJ9YDtcclxuXHJcbiAgICAgICAgICAgIHRpdGxlID0gdGl0bGUucmVwbGFjZSgvXFxzKy9nLCAnICcpLnRyaW0oKTtcclxuICAgICAgICAgICAgdGl0bGUgPSB0aXRsZS5yZXBsYWNlKC9eKE5ld3xGaXJzdClcXHMqQ2hhcHRlclxccyovaSwgJycpO1xyXG4gICAgICAgICAgICB0aXRsZSA9IHRpdGxlLnJlcGxhY2UoL1xccyooSmFudWFyeXxGZWJydWFyeXxNYXJjaHxBcHJpbHxNYXl8SnVuZXxKdWx5fEF1Z3VzdHxTZXB0ZW1iZXJ8T2N0b2JlcnxOb3ZlbWJlcnxEZWNlbWJlcilcXHMrXFxkezEsMn0oPzpzdHxuZHxyZHx0aCk/LD9cXHMqXFxkezR9XFxzKiQvaSwgJycpO1xyXG4gICAgICAgICAgICB0aXRsZSA9IHRpdGxlLnRyaW0oKTtcclxuXHJcbiAgICAgICAgICAgIGxldCB1cGxvYWREYXRlO1xyXG4gICAgICAgICAgICBjb25zdCBwYXJlbnQgPSBsaW5rLmNsb3Nlc3QoJ2RpdiwgYScpO1xyXG4gICAgICAgICAgICBpZiAocGFyZW50KSB7XHJcbiAgICAgICAgICAgICAgICBjb25zdCBkYXRlVGV4dCA9IHBhcmVudC50ZXh0Q29udGVudCB8fCAnJztcclxuICAgICAgICAgICAgICAgIGNvbnN0IGRhdGVNYXRjaCA9IGRhdGVUZXh0Lm1hdGNoKC8oXFx3KyBcXGQrKD86c3R8bmR8cmR8dGgpPyw/IFxcZHs0fSkvaSk7XHJcbiAgICAgICAgICAgICAgICBpZiAoZGF0ZU1hdGNoKSB1cGxvYWREYXRlID0gRGF0ZS5wYXJzZShkYXRlTWF0Y2hbMV0pO1xyXG4gICAgICAgICAgICB9XHJcblxyXG4gICAgICAgICAgICBjb25zdCBjaGFwdGVyVXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke21hbmdhSWR9L2NoYXB0ZXIvJHtjaGFwdGVyTnVtfWA7XHJcblxyXG4gICAgICAgICAgICBjaGFwdGVycy5wdXNoKHtcclxuICAgICAgICAgICAgICAgIGlkOiBjaGFwdGVySWQsXHJcbiAgICAgICAgICAgICAgICB0aXRsZTogdGl0bGUuaW5jbHVkZXMoJ0NoYXB0ZXInKSA/IHRpdGxlIDogYENoYXB0ZXIgJHtjaGFwdGVyTnVtYmVyfWAsXHJcbiAgICAgICAgICAgICAgICBjaGFwdGVyTnVtYmVyLFxyXG4gICAgICAgICAgICAgICAgdXJsOiBjaGFwdGVyVXJsLFxyXG4gICAgICAgICAgICAgICAgdXBsb2FkRGF0ZTogaXNOYU4odXBsb2FkRGF0ZSkgPyB1bmRlZmluZWQgOiB1cGxvYWREYXRlLFxyXG4gICAgICAgICAgICB9KTtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGNoYXB0ZXJzLnNvcnQoKGEsIGIpID0+IGIuY2hhcHRlck51bWJlciAtIGEuY2hhcHRlck51bWJlcik7XHJcbiAgICAgICAgcmV0dXJuIGNoYXB0ZXJzO1xyXG4gICAgfSxcclxuXHJcbiAgICBhc3luYyBnZXRDaGFwdGVyUGFnZXMoY2hhcHRlcklkKSB7XHJcbiAgICAgICAgY29uc3QgdXJsID0gYCR7QkFTRV9VUkx9L3Nlcmllcy8ke2NoYXB0ZXJJZH1gO1xyXG4gICAgICAgIGNvbnN0IGh0bWwgPSBhd2FpdCBmZXRjaFBhZ2UodXJsKTtcclxuXHJcbiAgICAgICAgY29uc3QgcmVnZXhSZXN1bHQgPSBleHRyYWN0UGFnZXNWaWFSZWdleENsdXN0ZXJpbmcoaHRtbCk7XHJcblxyXG4gICAgICAgIGlmIChyZWdleFJlc3VsdC5sZW5ndGggPiAzKSB7XHJcbiAgICAgICAgICAgIHJldHVybiByZWdleFJlc3VsdDtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIGNvbnN0IGRvbVJlc3VsdCA9IGV4dHJhY3RQYWdlc1ZpYURvbShodG1sKTtcclxuXHJcbiAgICAgICAgaWYgKGRvbVJlc3VsdC5sZW5ndGggPiByZWdleFJlc3VsdC5sZW5ndGgpIHtcclxuICAgICAgICAgICAgcmV0dXJuIGRvbVJlc3VsdDtcclxuICAgICAgICB9XHJcblxyXG4gICAgICAgIHJldHVybiByZWdleFJlc3VsdDtcclxuICAgIH0sXHJcblxyXG4gICAgZ2V0SW1hZ2VIZWFkZXJzKCkge1xyXG4gICAgICAgIHJldHVybiB7XHJcbiAgICAgICAgICAgICdSZWZlcmVyJzogQkFTRV9VUkwgKyAnLycsXHJcbiAgICAgICAgICAgICdVc2VyLUFnZW50JzogJ01vemlsbGEvNS4wIChXaW5kb3dzIE5UIDEwLjA7IFdpbjY0OyB4NjQpIEFwcGxlV2ViS2l0LzUzNy4zNiAoS0hUTUwsIGxpa2UgR2Vja28pIENocm9tZS8xMjAuMC4wLjAgU2FmYXJpLzUzNy4zNicsXHJcbiAgICAgICAgfTtcclxuICAgIH0sXHJcbn07XHJcbiJdLAogICJtYXBwaW5ncyI6ICI7QUFBQSxJQUFNLFdBQVc7QUFFakIsSUFBTSxRQUFRLENBQUMsT0FBTyxJQUFJLFFBQVEsYUFBVyxXQUFXLFNBQVMsRUFBRSxDQUFDO0FBRXBFLElBQUksa0JBQWtCO0FBQ3RCLElBQU0sdUJBQXVCO0FBRTdCLGVBQWUsVUFBVSxLQUFLLFVBQVUsR0FBRztBQUN2QyxRQUFNLE1BQU0sS0FBSyxJQUFJO0FBQ3JCLFFBQU0sZ0JBQWdCLE1BQU07QUFDNUIsTUFBSSxnQkFBZ0Isc0JBQXNCO0FBQ3RDLFVBQU0sTUFBTSx1QkFBdUIsYUFBYTtBQUFBLEVBQ3BEO0FBQ0Esb0JBQWtCLEtBQUssSUFBSTtBQUUzQixNQUFJO0FBQ0EsVUFBTSxXQUFXLE1BQU0sTUFBTSxLQUFLO0FBQUEsTUFDOUIsU0FBUztBQUFBLFFBQ0wsY0FBYztBQUFBLFFBQ2QsVUFBVTtBQUFBLFFBQ1YsbUJBQW1CO0FBQUEsUUFDbkIsV0FBVyxXQUFXO0FBQUEsTUFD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
