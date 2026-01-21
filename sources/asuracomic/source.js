const BASE_URL = 'https://asuracomic.net';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 500;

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
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5',
                'Referer': BASE_URL + '/',
            },
        });

        if (response.status === 429) {
            if (retries > 0) {
                await delay(2000 + Math.random() * 1000);
                return fetchPage(url, retries - 1);
            }
            throw new Error('HTTP 429: Too Many Requests');
        }

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText} fetching ${url}`);
        }

        return response.text();
    } catch (error) {
        if (error.cause && (error.cause.code === 'ECONNRESET' || error.cause.code === 'ETIMEDOUT')) {
            if (retries > 0) {
                await delay(1000);
                return fetchPage(url, retries - 1);
            }
        }
        throw error;
    }
}

function parseHTMLDoc(html) {
    const globalParseHTML = typeof parseHTML !== 'undefined' ? parseHTML : null;
    if (globalParseHTML) {
        return globalParseHTML(html);
    }
    const parser = new DOMParser();
    return parser.parseFromString(html, 'text/html');
}

function parseMangaList(doc) {
    const items = [];
    const seenIds = new Set();
    const mangaLinks = doc.querySelectorAll('a[href*="series/"]');

    for (const link of mangaLinks) {
        try {
            const href = link.getAttribute('href') || '';
            const match = href.match(/series\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i);
            if (!match) continue;

            const id = match[1];
            if (seenIds.has(id)) continue;

            const img = link.querySelector('img');
            if (!img) continue;

            let coverUrl = img.getAttribute('src') || img.getAttribute('data-src') || '';
            if (!coverUrl) continue;
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
            else if (!coverUrl.startsWith('http')) coverUrl = BASE_URL + (coverUrl.startsWith('/') ? '' : '/') + coverUrl;

            const spans = link.querySelectorAll('span');
            let title = '';

            for (const span of spans) {
                const className = span.className || '';
                if (className.includes('font-bold') && className.includes('block')) {
                    title = span.textContent?.trim() || '';
                    break;
                }
            }

            if (!title) {
                const titleSpan = link.querySelector('span[class*="font-bold"]');
                if (titleSpan) {
                    title = titleSpan.textContent?.trim() || '';
                }
            }

            if (!title || title.length < 2) continue;
            if (title.toLowerCase().match(/^(home|bookmarks|comics|login|recruitment|popular)$/)) continue;

            seenIds.add(id);

            items.push({
                id,
                title,
                coverUrl,
                url: href.startsWith('http') ? href : BASE_URL + (href.startsWith('/') ? '' : '/') + href,
            });
        } catch (e) {
            console.error('Error parsing manga item:', e);
        }
    }

    return items;
}

function parseLatestManga(doc) {
    const items = [];
    const seenIds = new Set();
    const itemGrids = doc.querySelectorAll('div.grid');

    for (const grid of itemGrids) {
        try {
            const imgLink = grid.querySelector('a[href*="/series/"] img') ? grid.querySelector('a[href*="/series/"]') : null;
            if (!imgLink) continue;

            const seriesLinks = grid.querySelectorAll('a[href*="/series/"]');
            let titleLink = null;

            for (const link of seriesLinks) {
                if (link !== imgLink && link.textContent.trim().length > 0) {
                    titleLink = link;
                    break;
                }
            }

            if (!titleLink) continue;

            const href = titleLink.getAttribute('href') || '';
            const match = href.match(/\/series\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i);
            if (!match) continue;

            const id = match[1];
            if (seenIds.has(id)) continue;

            const title = titleLink.textContent.trim();
            if (!title) continue;

            const img = imgLink.querySelector('img');
            let coverUrl = img ? (img.getAttribute('src') || img.getAttribute('data-src') || '') : '';
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
            else if (coverUrl && !coverUrl.startsWith('http')) coverUrl = BASE_URL + (coverUrl.startsWith('/') ? '' : '/') + coverUrl;

            seenIds.add(id);
            items.push({
                id,
                title,
                coverUrl,
                url: href.startsWith('http') ? href : BASE_URL + (href.startsWith('/') ? '' : '/') + href,
            });

        } catch (e) {
            console.error('Error parsing latest manga item:', e);
        }
    }

    return items;
}

function hasNextPage(doc, currentPage) {
    const nextLinks = doc.querySelectorAll('a[href*="page="]');
    for (const link of nextLinks) {
        const href = link.getAttribute('href') || '';
        const match = href.match(/page=(\d+)/);
        if (match && parseInt(match[1]) > currentPage) {
            return true;
        }
    }

    const buttons = Array.from(doc.querySelectorAll('a, button'));
    for (const btn of buttons) {
        const text = btn.textContent?.trim().toLowerCase() || '';
        if (text === 'next' || text.includes('»') || text.includes('next')) {
            if (btn.disabled) return false;

            const style = btn.getAttribute('style') || '';
            const className = btn.getAttribute('class') || '';

            if (style.includes('display:none') || style.includes('display: none')) return false;
            if (style.includes('pointer-events:none') || style.includes('pointer-events: none')) return false;
            if (className.includes('disabled') || className.includes('opacity-50')) return false;

            return true;
        }
    }

    const homepageNext = doc.querySelector(`a[href="/page/${currentPage + 1}"]`);
    if (homepageNext) return true;

    return false;
}

function extractPagesViaRegexClustering(html) {
    const regex = /https?:\\?\/?\\?\/?[^"'\s\\]+\.(?:webp|jpg|png|jpeg)/gi;
    const matches = html.match(regex) || [];

    const items = [];
    const seen = new Set();

    matches.forEach(m => {
        let src = m.replace(/\\/g, '');
        if (src.startsWith('//')) src = 'https:' + src;
        if (!src.startsWith('http')) return;
        if (!src.includes('gg.asuracomic.net') && !src.includes('storage')) return;
        if (src.includes('logo') || src.includes('avatar') || src.includes('icon') || src.includes('banner')) return;

        if (seen.has(src)) return;
        seen.add(src);

        const idMatch = src.match(/\/media\/(\d+)\//);
        const mediaId = idMatch ? parseInt(idMatch[1], 10) : 0;

        if (mediaId === 0) return;

        let filename = src.split('/').pop().split('.')[0];
        filename = filename.replace(/-optimized$/, '').replace(/_result-optimized$/, '');

        const pageNumMatch = filename.match(/^(\d+)/);
        const pageNum = pageNumMatch ? parseInt(pageNumMatch[1], 10) : null;

        items.push({ src, mediaId, pageNum });
    });

    if (items.length === 0) return [];

    const pagesWithNumericFilename = items.filter(item => item.pageNum !== null);

    if (pagesWithNumericFilename.length >= 5) {
        pagesWithNumericFilename.sort((a, b) => a.mediaId - b.mediaId);

        const clusters = [];
        let currentCluster = [pagesWithNumericFilename[0]];
        const RELAXED_GAP = 100;

        for (let i = 1; i < pagesWithNumericFilename.length; i++) {
            const prev = pagesWithNumericFilename[i - 1];
            const curr = pagesWithNumericFilename[i];

            if (curr.mediaId - prev.mediaId <= RELAXED_GAP) {
                currentCluster.push(curr);
            } else {
                clusters.push(currentCluster);
                currentCluster = [curr];
            }
        }
        clusters.push(currentCluster);

        let bestCluster = clusters[0];
        let bestUniquePages = new Set(clusters[0].map(p => p.pageNum)).size;

        for (const cluster of clusters) {
            const uniquePages = new Set(cluster.map(p => p.pageNum)).size;
            if (uniquePages > bestUniquePages) {
                bestCluster = cluster;
                bestUniquePages = uniquePages;
            }
        }

        bestCluster.sort((a, b) => a.pageNum - b.pageNum);

        const seenPageNums = new Set();
        const uniquePages = [];
        for (const page of bestCluster) {
            if (!seenPageNums.has(page.pageNum)) {
                seenPageNums.add(page.pageNum);
                uniquePages.push(page);
            }
        }

        return uniquePages.map(p => p.src);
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

    const useNumericSort = mainCluster.every(item => item.pageNum !== null);

    if (useNumericSort) {
        mainCluster.sort((a, b) => a.pageNum - b.pageNum);
    } else {
        mainCluster.sort((a, b) => a.mediaId - b.mediaId);
    }

    return mainCluster.map(p => p.src);
}

function extractPagesViaDom(html) {
    const doc = parseHTMLDoc(html);
    const pages = [];
    const allImages = doc.querySelectorAll('img');

    for (const img of allImages) {
        const alt = img.getAttribute('alt') || '';
        const pageMatch = alt.match(/chapter\s+page\s+(\d+)/i);

        if (pageMatch) {
            const pageNum = parseInt(pageMatch[1], 10);
            let src = img.getAttribute('src') || img.getAttribute('data-src') || '';

            if (!src) continue;

            if (src.startsWith('//')) src = 'https:' + src;
            else if (!src.startsWith('http')) src = BASE_URL + (src.startsWith('/') ? '' : '/') + src;

            if (!src.includes('gg.asuracomic.net') && !src.includes('storage')) continue;

            pages.push({ src, pageNum });
        }
    }

    pages.sort((a, b) => a.pageNum - b.pageNum);

    return pages.map(p => p.src);
}

module.exports = {
    async normalizeTachiURL(rawId, title) {
        if (!title) return rawId;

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
            'AsuraScans',
            'Asura Scans',
            'AsuraComic',
            'asurascans'
        ];
    },

    getImageHeaders() {
        return {
            'Referer': BASE_URL + '/',
        };
    },

    async getPopularManga(page) {
        const url = `${BASE_URL}/series?page=${page}&order=popular`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseMangaList(doc),
            hasNextPage: hasNextPage(doc, page),
        };
    },

    async getLatestManga(page) {
        const url = page === 1 ? `${BASE_URL}/` : `${BASE_URL}/page/${page}`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseLatestManga(doc),
            hasNextPage: hasNextPage(doc, page),
        };
    },

    async searchManga(query, page) {
        const url = `${BASE_URL}/series?page=${page}&name=${encodeURIComponent(query)}`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseMangaList(doc),
            hasNextPage: hasNextPage(doc, page),
        };
    },

    async getMangaDetails(mangaId) {
        let url = `${BASE_URL}/series/${mangaId}`;
        if (mangaId.startsWith('http')) {
            url = mangaId;
        } else if (mangaId.startsWith('/')) {
            const slug = mangaId.split('/').filter(Boolean).pop();
            url = `${BASE_URL}/series/${slug}`;
        }

        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        let title = '';
        const titleEl = doc.querySelector('span.text-xl.font-bold');
        if (titleEl) {
            title = titleEl.textContent?.trim() || '';
        }

        if (!title) {
            const ogTitle = doc.querySelector('meta[property="og:title"]');
            const ogContent = ogTitle?.getAttribute('content') || '';
            title = ogContent.replace(/ - Asura Scans$/i, '').trim() || mangaId;
        }

        let coverUrl = '';
        const posterImg = doc.querySelector('img[alt="poster"]');
        if (posterImg) {
            coverUrl = posterImg.getAttribute('src') || posterImg.getAttribute('data-src') || '';
        }
        if (!coverUrl) {
            const ogImage = doc.querySelector('meta[property="og:image"]');
            coverUrl = ogImage?.getAttribute('content') || '';
        }
        if (!coverUrl) {
            const img = doc.querySelector('img[src*="storage"]');
            coverUrl = img?.getAttribute('src') || '';
        }
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
        else if (coverUrl && !coverUrl.startsWith('http')) coverUrl = BASE_URL + (coverUrl.startsWith('/') ? '' : '/') + coverUrl;

        let description = '';
        const headers = doc.querySelectorAll('h3');
        for (const h of headers) {
            if (h.textContent?.toLowerCase().includes('synopsis')) {
                const parent = h.parentElement;
                if (parent) {
                    const p = parent.querySelector('p');
                    if (p) {
                        description = p.textContent?.trim() || '';
                        break;
                    }
                }

                let next = h.nextElementSibling;
                while (next && next.tagName !== 'H3') {
                    const text = next.textContent?.trim();
                    if (text && text.length > 20 && !text.toLowerCase().includes('keywords')) {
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
            description = metaDesc?.getAttribute('content') || '';
        }
        description = description.trim();

        const genres = [];
        const genreButtons = doc.querySelectorAll('button');
        for (const btn of genreButtons) {
            const genre = btn.textContent?.trim();
            if (genre && genre.length > 1 && genre.length < 30 &&
                !genre.toLowerCase().includes('start') &&
                !genre.toLowerCase().includes('add') &&
                !genre.toLowerCase().includes('chapter') &&
                !genres.includes(genre)) {
                genres.push(genre);
            }
        }

        let status = 'unknown';
        const statusLabel = Array.from(doc.querySelectorAll('h3')).find(el => el.textContent?.trim() === 'Status');
        if (statusLabel && statusLabel.nextElementSibling) {
            status = statusLabel.nextElementSibling.textContent?.trim().toLowerCase() || 'unknown';
        } else {
            const statusMatch = html.match(/>\s*(Ongoing|Completed|Hiatus|Dropped)\s*</i);
            if (statusMatch) status = statusMatch[1].toLowerCase();
        }

        let author = '';
        const authorLabel = Array.from(doc.querySelectorAll('h3')).find(el => el.textContent?.trim() === 'Author');
        if (authorLabel && authorLabel.nextElementSibling) {
            author = authorLabel.nextElementSibling.textContent?.trim() || '';
        } else {
            const authorMatch = html.match(/Author[:\s]+([^<\n]+)/i);
            if (authorMatch) author = authorMatch[1].trim();
        }

        return {
            id: mangaId,
            title,
            coverUrl,
            author: author || 'Unknown',
            artist: author || 'Unknown',
            description,
            status,
            genres,
            url,
        };
    },

    async getChapterList(mangaId) {
        let url = `${BASE_URL}/series/${mangaId}`;
        if (mangaId.startsWith('http')) {
            url = mangaId;
        } else if (mangaId.startsWith('/')) {
            const slug = mangaId.split('/').filter(Boolean).pop();
            url = `${BASE_URL}/series/${slug}`;
        }

        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        const chapters = [];
        const seenChapters = new Set();

        const chapterLinks = doc.querySelectorAll('a[href*="/chapter/"]');

        for (const link of chapterLinks) {
            const href = link.getAttribute('href') || '';

            const chapterMatch = href.match(/\/chapter\/(\d+(?:\.\d+)?)/i);
            if (!chapterMatch) continue;

            const chapterNum = chapterMatch[1];
            const chapterNumber = parseFloat(chapterNum);

            if (seenChapters.has(chapterNumber)) continue;
            seenChapters.add(chapterNumber);

            const chapterId = `${mangaId}/chapter/${chapterNum}`;
            let title = link.textContent?.trim() || `Chapter ${chapterNumber}`;

            title = title.replace(/\s+/g, ' ').trim();
            title = title.replace(/^(New|First)\s*Chapter\s*/i, '');
            title = title.replace(/\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?,?\s*\d{4}\s*$/i, '');
            title = title.trim();

            let uploadDate;
            const parent = link.closest('div, a');
            if (parent) {
                const dateText = parent.textContent || '';
                const dateMatch = dateText.match(/(\w+ \d+(?:st|nd|rd|th)?,? \d{4})/i);
                if (dateMatch) uploadDate = Date.parse(dateMatch[1]);
            }

            const chapterUrl = `${BASE_URL}/series/${mangaId}/chapter/${chapterNum}`;

            chapters.push({
                id: chapterId,
                title: title.includes('Chapter') ? title : `Chapter ${chapterNumber}`,
                chapterNumber,
                url: chapterUrl,
                uploadDate: isNaN(uploadDate) ? undefined : uploadDate,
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
            'Referer': BASE_URL + '/',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        };
    },
};
