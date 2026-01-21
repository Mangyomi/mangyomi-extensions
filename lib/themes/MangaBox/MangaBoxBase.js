/**
 * @fileoverview MangaBox Theme Factory
 * Creates a complete source implementation from a simple config.
 * All MangaBox sites use identical endpoints, just different baseUrl.
 * 
 * Usage:
 *   const config = { baseUrl: 'https://www.mangakakalot.gg', name: 'Mangakakalot', ... };
 *   module.exports = createMangaBoxSource(config);
 */

const { delay, normalizeSlug, parseHTMLDoc, fixUrl, createRateLimiter } = require('../../core/BaseSource');

// ============================================================
// Default Configuration
// ============================================================

const DEFAULT_CONFIG = {
    // Required - must be overridden
    baseUrl: '',
    name: 'MangaBox',
    id: 'mangabox',

    // Rate limiting
    rateLimit: 600,

    // Image server (for getMangaCover fast path)
    coverServer: 'https://img-r1.2xstorage.com/thumb',

    // Tachiyomi source names this extension maps to
    tachiyomiNames: [],

    // Has JSON chapter API? (only some sites)
    hasChapterApi: true,
};

// ============================================================
// Default Selectors
// ============================================================

const DEFAULT_SELECTORS = {
    mangaItem: '.list-comic-item-wrap, .list-truyen-item-wrap, .story_item, .content-genres-item',
    mangaLink: '.list-story-item, a[href*="/manga/"]',
    mangaTitle: 'h3 a',
    mangaCover: 'img',
    slugPattern: /\/manga\/([^\/\?]+)/,
    nextPage: '.page_last, a.page_blue.page_last, a.page_blue:not(.page_last)',
    infoContainer: '.manga-info-text, .story-info-right',
    detailTitle: 'h1',
    detailCover: '.manga-info-pic img, .story-info-left img, .info-image img',
    chapterList: '.chapter-list, .row-content-chapter',
    chapterLink: '.chapter-list a, .row-content-chapter a, a.chapter-name',
    chapterDate: '.chapter-time, span[title], .chapter-time-text',
    readerContainer: '.container-chapter-reader, .vung-doc, #vungdoc',
    detailDescription: '#panel-story-info-description, #noidungm, .panel-story-info-description, [itemprop="description"]',
};

// ============================================================
// Default Headers
// ============================================================

const DEFAULT_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'same-origin',
    'Sec-Fetch-User': '?1',
    'Sec-Ch-Ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"',
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': '"Windows"',
    'Upgrade-Insecure-Requests': '1',
};

// ============================================================
// Filter System
// ============================================================

const FILTER_GRID = {
    'newest-all': 1, 'newest-completed': 2, 'newest-ongoing': 3,
    'latest-all': 4, 'latest-completed': 5, 'latest-ongoing': 6,
    'topread-all': 7, 'topread-completed': 8, 'topread-ongoing': 9
};

const DEFAULT_GENRES = [
    { value: 'all', label: 'All Genres' },
    { value: 'action', label: 'Action' },
    { value: 'adventure', label: 'Adventure' },
    { value: 'comedy', label: 'Comedy' },
    { value: 'drama', label: 'Drama' },
    { value: 'fantasy', label: 'Fantasy' },
    { value: 'harem', label: 'Harem' },
    { value: 'historical', label: 'Historical' },
    { value: 'horror', label: 'Horror' },
    { value: 'isekai', label: 'Isekai' },
    { value: 'josei', label: 'Josei' },
    { value: 'martial-arts', label: 'Martial Arts' },
    { value: 'mature', label: 'Mature' },
    { value: 'mystery', label: 'Mystery' },
    { value: 'psychological', label: 'Psychological' },
    { value: 'romance', label: 'Romance' },
    { value: 'school-life', label: 'School Life' },
    { value: 'sci-fi', label: 'Sci-Fi' },
    { value: 'seinen', label: 'Seinen' },
    { value: 'shoujo', label: 'Shoujo' },
    { value: 'shounen', label: 'Shounen' },
    { value: 'slice-of-life', label: 'Slice of Life' },
    { value: 'sports', label: 'Sports' },
    { value: 'supernatural', label: 'Supernatural' },
    { value: 'tragedy', label: 'Tragedy' },
    { value: 'webtoons', label: 'Webtoons' },
];

const GENRE_BLOCKLIST = [
    'login', 'register', 'log in', 'sign up', 'rate', 'vote', 'upvote', 'downvote',
    'home', 'manga list', 'new release', 'latest updates', 'hot manga',
    'best', 'newest', 'oldest', 'weekly', 'monthly', 'all',
    'surprised', 'angry', 'sad', 'funny', 'love',
    'open toraka.com', 'learn more',
];

// ============================================================
// Factory Function
// ============================================================

/**
 * Create a complete MangaBox source from config.
 * @param {Object} config - Source configuration
 * @returns {Object} - Complete source implementation
 */
function createMangaBoxSource(config) {
    const cfg = { ...DEFAULT_CONFIG, ...config };
    const selectors = { ...DEFAULT_SELECTORS, ...config.selectors };
    const rateLimiter = createRateLimiter(cfg.rateLimit);

    // ========== HTTP Client with Cloudflare Handling ==========
    async function fetchPage(url, retries = 2) {
        await rateLimiter.wait();

        try {
            // Use browserFetch for sites with Cloudflare protection
            // This shares the session cookies with the main browser window
            const response = await browserFetch(url);

            if (response.status === 429) {
                if (retries > 0) {
                    console.warn(`[${cfg.name}] Rate limited, waiting...`);
                    await delay(2000 + Math.random() * 1000);
                    return fetchPage(url, retries - 1);
                }
                throw new Error('HTTP 429: Rate Limit Exceeded');
            }

            if (!response.ok) {
                throw new Error(`HTTP ${response.status} fetching ${url}`);
            }

            return response.text();
        } catch (error) {
            if (error.cause?.code === 'ECONNRESET' && retries > 0) {
                await delay(1000);
                return fetchPage(url, retries - 1);
            }
            throw error;
        }
    }

    // ========== Smart ID Routing (for Manganato compat) ==========
    function routeMangaUrl(mangaId) {
        let cleanId = mangaId;
        if (!mangaId.startsWith('http')) {
            if (cleanId.startsWith('/')) cleanId = cleanId.substring(1);
            if (cleanId.startsWith('manga/')) cleanId = cleanId.replace('manga/', '');
        }

        if (mangaId.startsWith('http')) {
            let url = mangaId;
            if (url.includes('readmanganato.com') || url.includes('manganelo.com') || url.includes('manganato.com')) {
                url = url.replace(/https?:\/\/(readmanganato\.com|manganelo\.com|manganato\.com)/, 'https://chapmanganato.to');
            }
            return { url, cleanId, isManganato: false };
        } else if (cleanId.match(/^manga-[a-z0-9]+$/i)) {
            return { url: `https://chapmanganato.to/${cleanId}`, cleanId, isManganato: true };
        }
        return { url: `${cfg.baseUrl}/manga/${cleanId}`, cleanId, isManganato: false };
    }

    // ========== Parsing Helpers ==========
    function parseMangaList(doc) {
        const items = [];
        const mangaItems = doc.querySelectorAll(selectors.mangaItem);

        for (const item of mangaItems) {
            try {
                const itemHtml = item.innerHTML?.toLowerCase() || '';
                if (itemHtml.includes('advertisement') || itemHtml.includes('sponsor') || itemHtml.includes('soulmate')) continue;

                const linkEl = item.querySelector('.list-story-item') || item.querySelector(selectors.mangaLink) || item.querySelector('a');
                if (!linkEl) continue;

                const url = linkEl.href || linkEl.getAttribute('href') || '';
                const match = url.match(selectors.slugPattern);
                if (!match) continue;

                const id = match[1];
                const titleEl = item.querySelector(selectors.mangaTitle);
                const imgEl = item.querySelector(selectors.mangaCover);
                const title = titleEl?.textContent?.trim() || linkEl.getAttribute('title') || imgEl?.alt || '';
                if (!title || title.length < 2) continue;

                let coverUrl = imgEl?.src || imgEl?.getAttribute('data-src') || '';
                coverUrl = fixUrl(coverUrl, cfg.baseUrl);

                if (coverUrl.includes('doubleclick') || coverUrl.includes('googlesyndication')) continue;

                items.push({ id, title: title.replace(/\s+/g, ' ').trim(), coverUrl, url: `${cfg.baseUrl}/manga/${id}` });
            } catch { }
        }
        return items;
    }

    function hasNextPage(doc) {
        return !!doc.querySelector(selectors.nextPage);
    }

    function isValidGenre(genre) {
        if (!genre) return false;
        const lower = genre.toLowerCase();
        return !lower.includes('genre :') && !GENRE_BLOCKLIST.includes(lower);
    }

    // ========== Return Source Implementation ==========
    return {
        normalizeTachiURL(rawId, title) {
            let cleanId = rawId;
            if (rawId.includes('://')) {
                try { cleanId = new URL(rawId).pathname.replace(/^\//, '').replace(/\/.*$/, ''); }
                catch { cleanId = rawId.split('/').filter(Boolean).pop() || rawId; }
            }
            if (cleanId.startsWith('manga/')) cleanId = cleanId.replace('manga/', '');

            const looksLikeOldId = cleanId.match(/^(manga|read)-[a-z0-9]+$/i) || cleanId.match(/[a-z]{2,}\d{6,}/i);
            if (looksLikeOldId && title) {
                return title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
                    .replace(/['']/g, '-').replace(/\.(\d)/g, '-$1').replace(/[^\w\s-]/g, '')
                    .replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
            }
            return cleanId;
        },

        getTachiyomiSourceNames: () => cfg.tachiyomiNames.length ? cfg.tachiyomiNames : [cfg.name],

        getImageHeaders: () => ({ 'Referer': cfg.baseUrl + '/', 'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8' }),

        getFilters: () => [
            {
                id: 'sort', label: 'Order By', type: 'select', default: 'latest',
                options: [{ value: 'newest', label: 'Newest' }, { value: 'latest', label: 'Latest Updates' }, { value: 'topread', label: 'Top Read' }]
            },
            {
                id: 'status', label: 'Status', type: 'select', default: 'all',
                options: [{ value: 'all', label: 'All' }, { value: 'completed', label: 'Completed' }, { value: 'ongoing', label: 'Ongoing' }]
            },
            { id: 'genre', label: 'Genre', type: 'select', default: 'all', options: config.genres || DEFAULT_GENRES },
        ],

        async getPopularManga(page, filters = {}) {
            const code = FILTER_GRID[`${filters.sort || 'topread'}-${filters.status || 'all'}`] || 7;
            const url = `${cfg.baseUrl}/genre/${filters.genre || 'all'}?filter=${code}&page=${page}`;
            const doc = parseHTMLDoc(await fetchPage(url));
            return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
        },

        async getLatestManga(page, filters = {}) {
            const code = FILTER_GRID[`${filters.sort || 'latest'}-${filters.status || 'all'}`] || 4;
            const url = `${cfg.baseUrl}/genre/${filters.genre || 'all'}?filter=${code}&page=${page}`;
            const doc = parseHTMLDoc(await fetchPage(url));
            return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
        },

        async searchManga(query, page) {
            const url = `${cfg.baseUrl}/search/story/${query.replace(/\s+/g, '_')}?page=${page}`;
            try {
                const response = await browserFetch(url);
                if (!response.ok) return { manga: [], hasNextPage: false };
                const doc = parseHTMLDoc(await response.text());
                return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
            } catch { return { manga: [], hasNextPage: false }; }
        },

        async getMangaDetails(mangaId) {
            const { url: initialUrl } = routeMangaUrl(mangaId);
            let url = initialUrl, html, doc;

            try { html = await fetchPage(url); } catch (e) {
                if (url.includes('chapmanganato.to')) {
                    url = url.replace('chapmanganato.to', 'natomanga.com');
                    html = await fetchPage(url);
                } else throw e;
            }

            doc = parseHTMLDoc(html);
            let infoText = doc.querySelector(selectors.infoContainer);

            if (!infoText && url.includes('chapmanganato.to')) {
                url = url.replace('chapmanganato.to', 'natomanga.com');
                try { doc = parseHTMLDoc(await fetchPage(url)); infoText = doc.querySelector(selectors.infoContainer); } catch { }
            }
            if (!infoText) throw new Error(`Invalid page for ${url}`);

            const title = infoText.querySelector('h1')?.textContent?.trim() || mangaId;
            let coverImg = doc.querySelector(selectors.detailCover);
            let coverUrl = fixUrl(coverImg?.src || coverImg?.getAttribute('data-src') || '', new URL(url).origin);

            const infoItems = doc.querySelectorAll('.manga-info-text li, .variations-tableInfo tr, .story-info-right-extent p');
            let author = '', status = 'unknown';
            const genres = [];

            for (const item of infoItems) {
                const text = item.textContent || '';
                if (text.toLowerCase().includes('author')) {
                    author = Array.from(item.querySelectorAll('a')).map(a => a.textContent?.trim()).filter(Boolean).join(', ')
                        || text.replace(/Author\s*[:\-]?\s*/i, '').trim();
                }
                if (text.toLowerCase().includes('status')) {
                    if (text.includes('ongoing')) status = 'ongoing';
                    else if (text.includes('completed')) status = 'completed';
                }
            }

            let genreLinks = doc.querySelectorAll('.genres-wrap .genre-list a');
            if (!genreLinks.length) {
                for (const row of doc.querySelectorAll('.variations-tableInfo tr')) {
                    if (row.textContent.includes('Genre')) { genreLinks = row.querySelectorAll('a'); break; }
                }
            }
            for (const link of genreLinks) {
                const g = link.textContent?.trim();
                if (isValidGenre(g)) genres.push(g);
            }

            let description = '';
            const descEl = doc.querySelector(selectors.detailDescription);
            if (descEl) description = descEl.textContent?.trim().replace(/^(Description|Summary)\s*[:\-]?\s*/i, '') || '';

            return { id: mangaId, title, coverUrl, author, description, status, genres, url };
        },

        async getMangaCover(mangaId) {
            let slug = mangaId.startsWith('http') ? (mangaId.match(/\/manga\/([^\/\?]+)/)?.[1] || null) : mangaId;
            if (!slug) return null;
            return `${cfg.coverServer}/${normalizeSlug(slug)}.webp`;
        },

        async getChapterList(mangaId) {
            const { url: initialUrl, cleanId } = routeMangaUrl(mangaId);

            // Try JSON API first
            if (cfg.hasChapterApi && !mangaId.startsWith('http') && !cleanId.match(/^manga-[a-z0-9]+$/i)) {
                try {
                    const apiUrl = `${cfg.baseUrl}/api/manga/${cleanId}/chapters?limit=-1&offset=0`;
                    const response = await serverFetch(apiUrl, { 'Accept': 'application/json', 'Referer': cfg.baseUrl + '/' });
                    if (response.ok) {
                        const data = JSON.parse(await response.text());
                        const chapters = data?.data?.chapters || data?.chapters;
                        if (Array.isArray(chapters)) {
                            return chapters.map(ch => ({
                                id: `${cleanId}/${ch.chapter_slug}`,
                                title: ch.chapter_name || `Chapter ${ch.chapter_num}`,
                                chapterNumber: ch.chapter_num,
                                url: `${cfg.baseUrl}/manga/${cleanId}/${ch.chapter_slug}`,
                                uploadDate: ch.updated_at ? Date.parse(ch.updated_at) : undefined,
                            }));
                        }
                    }
                } catch { }
            }

            // Fallback to HTML
            let url = initialUrl, html;
            try { html = await fetchPage(url); } catch (e) {
                if (url.includes('chapmanganato.to')) { url = url.replace('chapmanganato.to', 'natomanga.com'); html = await fetchPage(url); }
                else throw e;
            }

            const doc = parseHTMLDoc(html);
            const chapters = [];

            for (const link of doc.querySelectorAll(selectors.chapterLink)) {
                const href = link.href || link.getAttribute('href') || '';
                const text = link.textContent?.trim() || '';
                const match = href.match(/chapter[_-]?(\d+(?:[._-]\d+)?)/i) || text.match(/chapter\s*(\d+(?:\.\d+)?)/i);
                if (!match) continue;

                const chapterNumber = parseFloat(match[1].replace(/[_-]/g, '.'));
                const parentRow = link.closest('.row, li, tr');
                const timeEl = parentRow?.querySelector(selectors.chapterDate);
                const uploadDate = timeEl ? Date.parse(timeEl.textContent || timeEl.getAttribute('title') || '') : undefined;

                chapters.push({
                    id: `${mangaId}/chapter-${match[1]}`,
                    title: text || `Chapter ${chapterNumber}`,
                    chapterNumber,
                    url: href.startsWith('http') ? href : cfg.baseUrl + href,
                    uploadDate: isNaN(uploadDate) ? undefined : uploadDate,
                });
            }

            const seen = new Set();
            return chapters.filter(ch => { if (seen.has(ch.chapterNumber)) return false; seen.add(ch.chapterNumber); return true; })
                .sort((a, b) => b.chapterNumber - a.chapterNumber);
        },

        async getChapterPages(chapterId) {
            const doc = parseHTMLDoc(await fetchPage(`${cfg.baseUrl}/manga/${chapterId}`));
            const container = doc.querySelector(selectors.readerContainer);

            if (!container) {
                console.warn(`[${cfg.name}] No reader container found`);
                return [];
            }

            const images = container.querySelectorAll('img');
            const candidates = [];

            // Collect all valid image URLs
            for (const img of images) {
                let src = img.src || img.getAttribute('data-src') || img.getAttribute('data-original') || '';
                if (!src) continue;
                if (src.startsWith('//')) src = 'https:' + src;
                if (!src.startsWith('http')) continue;
                candidates.push(src);
            }

            if (candidates.length === 0) return [];
            if (candidates.length === 1) return candidates; // Single image, can't cluster

            // Extract domain+path pattern for clustering
            function getUrlPattern(url) {
                try {
                    const u = new URL(url);
                    // Get domain + first 2 path segments as pattern
                    const pathParts = u.pathname.split('/').filter(Boolean).slice(0, 2);
                    return u.hostname + '/' + pathParts.join('/');
                } catch { return url; }
            }

            // Count patterns to find the majority (manga images)
            const patternCounts = {};
            for (const url of candidates) {
                const pattern = getUrlPattern(url);
                patternCounts[pattern] = (patternCounts[pattern] || 0) + 1;
            }

            // Find the most common pattern (manga pages)
            let majorityPattern = '';
            let maxCount = 0;
            for (const [pattern, count] of Object.entries(patternCounts)) {
                if (count > maxCount) {
                    maxCount = count;
                    majorityPattern = pattern;
                }
            }

            // Filter: keep only URLs matching majority pattern
            const pages = [];
            for (const url of candidates) {
                const pattern = getUrlPattern(url);
                if (pattern === majorityPattern) {
                    pages.push(url);
                } else {
                    console.log(`[${cfg.name}] Filtered outlier: ${url.substring(0, 60)}...`);
                }
            }

            return pages;
        },
    };
}

module.exports = { createMangaBoxSource, DEFAULT_SELECTORS, DEFAULT_HEADERS, DEFAULT_GENRES, FILTER_GRID };
