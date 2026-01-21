/**
 * E-Hentai Extension for Mangyomi
 * Based on scraping logic from Agentic Extractor
 * Uses E-Hentai JSON API for faster data fetching
 */

const BASE_URL = 'https://e-hentai.org';
const API_URL = 'https://api.e-hentai.org/api.php';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 100; // Reduced for faster browsing

// Cursor-based pagination for E-Hentai (they use ?next=timestamp instead of page numbers)
const paginationCursors = {
    latest: null,     // Next cursor for getLatestManga
    popular: null,    // Next cursor for getPopularManga  
    search: {}        // Next cursor per search query
};

/**
 * Call E-Hentai JSON API
 */
async function fetchApi(method, params) {
    try {
        const body = {
            method,
            ...params
        };

        const response = await fetch(API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            },
            body: JSON.stringify(body),
        });

        if (!response.ok) {
            throw new Error(`API HTTP ${response.status}`);
        }

        return response.json();
    } catch (e) {
        console.error('[E-Hentai] API call failed:', e);
        throw e;
    }
}

/**
 * Fetch page with rate limiting and error handling
 */
async function fetchPage(url, retries = 2, useBrowser = false, fast = true) {
    const now = Date.now();
    const timeSinceLast = now - lastRequestTime;
    if (timeSinceLast < MIN_REQUEST_INTERVAL) {
        await delay(MIN_REQUEST_INTERVAL - timeSinceLast);
    }
    lastRequestTime = Date.now();

    if (useBrowser && typeof browserFetch === 'function') {
        console.log('[E-Hentai] Using browserFetch for:', url, fast ? '(fast mode)' : '');
        const response = await browserFetch(url, { fast: true });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: browserFetch failed`);
        }
        const text = await response.text();

        // Detect content warning page and bypass it (only try once)
        if (text.includes('Content Warning') && text.includes('View Gallery') && !url.includes('nw=')) {
            console.log('[E-Hentai] Content warning detected, adding nw=always to bypass');
            const separator = url.includes('?') ? '&' : '?';
            const bypassUrl = url + separator + 'nw=always';
            await delay(200);
            return fetchPage(bypassUrl, retries, useBrowser, fast);
        }

        // If still showing warning after bypass attempt, skip this gallery
        if (text.includes('Content Warning') && text.includes('View Gallery')) {
            console.warn('[E-Hentai] Content warning bypass failed - this gallery requires manual acknowledgment');
            throw new Error('Content warning page requires manual acknowledgment');
        }

        return text;
    }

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
                console.warn(`[E-Hentai] Rate limited on ${url}, waiting 3s...`);
                await delay(3000 + Math.random() * 1000);
                return fetchPage(url, retries - 1, useBrowser, fast);
            }
            throw new Error('HTTP 429: Too Many Requests');
        }

        // Try browserFetch for blocked requests
        if (response.status === 403 || response.status === 503) {
            if (typeof browserFetch === 'function') {
                console.log('[E-Hentai] Blocked, trying browserFetch...');
                return fetchPage(url, retries, true, fast);
            }
        }

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        const text = await response.text();

        // Detect content warning page and bypass it (only try once)
        if (text.includes('Content Warning') && text.includes('View Gallery') && !url.includes('nw=')) {
            console.log('[E-Hentai] Content warning detected, adding nw=always to bypass');
            const separator = url.includes('?') ? '&' : '?';
            const bypassUrl = url + separator + 'nw=always';
            await delay(200);
            return fetchPage(bypassUrl, retries, useBrowser, fast);
        }

        // If still showing warning after bypass attempt, skip
        if (text.includes('Content Warning') && text.includes('View Gallery')) {
            console.warn('[E-Hentai] Content warning bypass failed');
            throw new Error('Content warning page requires manual acknowledgment');
        }

        return text;
    } catch (error) {
        if (retries > 0 && typeof browserFetch === 'function') {
            console.log('[E-Hentai] Connection error, trying browserFetch:', error.message);
            return fetchPage(url, retries - 1, true, fast);
        }
        throw error;
    }
}

/**
 * Parse HTML document
 */
function parseHTMLDoc(html) {
    const globalParseHTML = typeof parseHTML !== 'undefined' ? parseHTML : null;
    if (globalParseHTML) {
        return globalParseHTML(html);
    }
    const parser = new DOMParser();
    return parser.parseFromString(html, 'text/html');
}

/**
 * Extract gallery ID from URL like /g/12345/abcdef/
 */
function extractGalleryId(url) {
    const match = url.match(/\/g\/(\d+)\/([a-f0-9]+)/);
    if (match) {
        return `${match[1]}/${match[2]}`;
    }
    // Fallback: just the number
    const numMatch = url.match(/\/g\/(\d+)/);
    return numMatch ? numMatch[1] : null;
}

/**
 * Parse gallery list from search results (table.itg layout)
 */
function parseGalleryList(doc) {
    const items = [];
    const seenIds = new Set();

    // E-Hentai uses table.itg with rows containing galleries
    // Each row has: category, thumbnail, title link
    const galleryRows = doc.querySelectorAll('table.itg tr');

    for (const row of galleryRows) {
        try {
            // Look for the title link in td.gl3c (or similar)
            const linkEl = row.querySelector('td.gl3c a') ||
                row.querySelector('td.glname a') ||
                row.querySelector('a[href*="/g/"]');

            if (!linkEl) continue;

            const href = linkEl.href || linkEl.getAttribute('href') || '';
            const id = extractGalleryId(href);
            if (!id || seenIds.has(id)) continue;
            seenIds.add(id);

            const title = linkEl.textContent?.trim() || `Gallery ${id}`;

            // Find thumbnail image
            const imgEl = row.querySelector('img');
            let coverUrl = imgEl?.getAttribute('data-src') || imgEl?.src || '';
            if (coverUrl.startsWith('//')) {
                coverUrl = 'https:' + coverUrl;
            }

            // If still no cover, try inline style background
            if (!coverUrl) {
                const thumbDiv = row.querySelector('.gl1c div, .glthumb div');
                if (thumbDiv) {
                    const style = thumbDiv.getAttribute('style') || '';
                    const bgMatch = style.match(/url\(([^)]+)\)/);
                    if (bgMatch) {
                        coverUrl = bgMatch[1].replace(/['"]/g, '');
                    }
                }
            }

            items.push({
                id,
                title: title.replace(/\s+/g, ' ').trim(),
                coverUrl,
                url: href.startsWith('http') ? href : BASE_URL + href,
            });
        } catch (e) {
            console.error('[E-Hentai] Error parsing gallery item:', e);
        }
    }

    return items;
}

/**
 * Check if there's a next page
 */
function hasNextPage(doc) {
    // E-Hentai uses a#unext for next page
    const nextLink = doc.querySelector('a#unext');
    if (nextLink) {
        const href = nextLink.getAttribute('href');
        return !!href && href !== '';
    }
    return false;
}

/**
 * Extract the next cursor from pagination link
 */
function getNextCursor(doc) {
    const nextLink = doc.querySelector('a#unext');
    if (nextLink) {
        const href = nextLink.getAttribute('href');
        if (href) {
            // Extract ?next=XXXXX parameter
            const match = href.match(/[?&]next=(\d+)/);
            if (match) {
                return match[1];
            }
        }
    }
    return null;
}

/**
 * Get total pages from pagination table (table.ptt)
 */
function getTotalPages(doc) {
    try {
        const paginationTable = doc.querySelector('table.ptt');
        if (!paginationTable) return 1;

        const tds = paginationTable.querySelectorAll('td');
        let maxPage = 1;

        for (const td of tds) {
            const text = td.textContent?.trim() || '';
            if (/^\d+$/.test(text)) {
                const pageNum = parseInt(text);
                if (pageNum > maxPage) maxPage = pageNum;
            }

            const link = td.querySelector('a');
            if (link) {
                const href = link.getAttribute('href') || '';
                const match = href.match(/[?&]p=(\d+)/);
                if (match) {
                    const pageNum = parseInt(match[1]) + 1; // p is 0-indexed
                    if (pageNum > maxPage) maxPage = pageNum;
                }
            }
        }

        return maxPage;
    } catch (e) {
        return 1;
    }
}
// Sequential viewer crawling using persistent browser session
// Much faster than creating new browser window for each request
async function getChapterPagesLegacy(chapterId) {
    const baseGalleryUrl = `${BASE_URL}/g/${chapterId}/`;

    // Collect all viewer URLs from gallery pages
    // Returns viewer URLs directly - getImageUrl will resolve them on-demand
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
                let href = link.getAttribute('href');
                if (href && !allViewerUrls.includes(href)) {
                    allViewerUrls.push(href.startsWith('http') ? href : BASE_URL + href);
                }
            }

            console.log(`[E-Hentai] Gallery page ${pageNum}: ${viewerLinks.length} URLs (total: ${allViewerUrls.length})`);

            // Find next gallery page
            const paginationLinks = galleryDoc.querySelectorAll('table.ptt td a');
            let hasNext = false;
            for (const link of paginationLinks) {
                if (link.textContent?.trim() === '>') {
                    const nextHref = link.getAttribute('href');
                    if (nextHref && nextHref !== galleryPageUrl) {
                        galleryPageUrl = nextHref.startsWith('http') ? nextHref : BASE_URL + nextHref;
                        hasNext = true;
                        break;
                    }
                }
            }
            if (!hasNext) galleryPageUrl = null;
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
        // E-Hentai IDs can be like "12345/abcdef" or just "12345"
        const match = rawId.match(/(\d+)(?:\/([a-f0-9]+))?/);
        if (match) {
            return match[2] ? `${match[1]}/${match[2]}` : match[1];
        }
        return rawId;
    },

    getTachiyomiSourceNames() {
        return [
            'E-Hentai',
            'EHentai',
            'e-hentai',
            'ehentai'
        ];
    },

    getImageHeaders() {
        return {
            'Referer': BASE_URL + '/',
        };
    },

    getFilters() {
        return [
            {
                id: 'category',
                label: 'Category',
                type: 'select',
                options: [
                    { value: '', label: 'All' },
                    { value: 'doujinshi', label: 'Doujinshi' },
                    { value: 'manga', label: 'Manga' },
                    { value: 'artistcg', label: 'Artist CG' },
                    { value: 'gamecg', label: 'Game CG' },
                    { value: 'western', label: 'Western' },
                    { value: 'non-h', label: 'Non-H' },
                    { value: 'imageset', label: 'Image Set' },
                    { value: 'cosplay', label: 'Cosplay' },
                    { value: 'asianporn', label: 'Asian Porn' },
                    { value: 'misc', label: 'Misc' },
                ],
                default: ''
            },
            {
                id: 'minRating',
                label: 'Minimum Rating',
                type: 'select',
                options: [
                    { value: '', label: 'Any' },
                    { value: '2', label: '2+ Stars' },
                    { value: '3', label: '3+ Stars' },
                    { value: '4', label: '4+ Stars' },
                    { value: '5', label: '5 Stars' },
                ],
                default: ''
            },
        ];
    },

    async getPopularManga(page, filters = {}) {
        try {
            // Build base URL - E-Hentai uses cursor-based pagination (?next=ID)
            let url = `${BASE_URL}/?f_search=english`;

            // For page 1, reset cursor. For subsequent pages, use stored cursor.
            if (page === 1) {
                paginationCursors.popular = null;
            } else if (paginationCursors.popular) {
                url += `&next=${paginationCursors.popular}`;
            }

            // Add filters
            if (filters.category) {
                url += `&f_cats=${filters.category}`;
            }
            if (filters.minRating) {
                url += `&f_srdd=${filters.minRating}`;
            }

            console.log(`[E-Hentai] getPopularManga page=${page}, cursor=${paginationCursors.popular}, URL=${url}`);

            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            // Extract and store next cursor for pagination
            paginationCursors.popular = getNextCursor(doc);

            return {
                manga: parseGalleryList(doc),
                hasNextPage: hasNextPage(doc),
            };
        } catch (e) {
            console.error('[E-Hentai] getPopularManga failed:', e);
            throw e;
        }
    },

    async getLatestManga(page, filters = {}) {
        try {
            // Build base URL - E-Hentai uses cursor-based pagination (?next=ID)
            let url = `${BASE_URL}/`;

            // For page 1, reset cursor. For subsequent pages, use stored cursor.
            if (page === 1) {
                paginationCursors.latest = null;
            } else if (paginationCursors.latest) {
                url += `?next=${paginationCursors.latest}`;
            }

            // Add filters
            const hasQuery = url.includes('?');
            if (filters.category) {
                url += (hasQuery ? '&' : '?') + `f_cats=${filters.category}`;
            }
            if (filters.minRating) {
                url += (url.includes('?') ? '&' : '?') + `f_srdd=${filters.minRating}`;
            }

            console.log(`[E-Hentai] getLatestManga page=${page}, cursor=${paginationCursors.latest}, URL=${url}`);

            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            // Extract and store next cursor for pagination
            paginationCursors.latest = getNextCursor(doc);

            return {
                manga: parseGalleryList(doc),
                hasNextPage: hasNextPage(doc),
            };
        } catch (e) {
            console.error('[E-Hentai] getLatestManga failed:', e);
            throw e;
        }
    },

    async searchManga(query, page, filters = {}) {
        try {
            const searchQuery = encodeURIComponent(query);
            let url = `${BASE_URL}/?f_search=${searchQuery}`;

            // Use per-query cursor for search pagination
            const queryKey = query.toLowerCase().trim();
            if (page === 1) {
                paginationCursors.search[queryKey] = null;
            } else if (paginationCursors.search[queryKey]) {
                url += `&next=${paginationCursors.search[queryKey]}`;
            }

            // Add filters
            if (filters.category) {
                url += `&f_cats=${filters.category}`;
            }
            if (filters.minRating) {
                url += `&f_srdd=${filters.minRating}`;
            }

            console.log(`[E-Hentai] searchManga page=${page}, query="${query}", URL=${url}`);

            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            // Extract and store next cursor for pagination
            paginationCursors.search[queryKey] = getNextCursor(doc);

            return {
                manga: parseGalleryList(doc),
                hasNextPage: hasNextPage(doc),
            };
        } catch (e) {
            console.error('[E-Hentai] searchManga failed:', e);
            throw e;
        }
    },

    async getMangaDetails(mangaId) {
        try {
            const url = `${BASE_URL}/g/${mangaId}/`;
            // Plain fetch for gallery page - much faster
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            // Title from #gn (Japanese) or #gj (English)
            const titleJp = doc.querySelector('#gn')?.textContent?.trim();
            const titleEn = doc.querySelector('#gj')?.textContent?.trim();
            const title = titleEn || titleJp || `Gallery ${mangaId}`;

            // Cover image
            const coverImg = doc.querySelector('#gd1 img, #gd1 div');
            let coverUrl = '';
            if (coverImg) {
                if (coverImg.tagName === 'IMG') {
                    coverUrl = coverImg.src || coverImg.getAttribute('data-src') || '';
                } else {
                    // Background image in div
                    const style = coverImg.getAttribute('style') || '';
                    const match = style.match(/url\(([^)]+)\)/);
                    if (match) {
                        coverUrl = match[1].replace(/['"]/g, '');
                    }
                }
            }

            // Parse metadata from #gdd (definition list)
            let uploader = '';
            let posted = '';
            let pages = 0;
            let category = '';

            const gddRows = doc.querySelectorAll('#gdd tr');
            for (const row of gddRows) {
                const label = row.querySelector('.gdt1')?.textContent?.toLowerCase() || '';
                const value = row.querySelector('.gdt2')?.textContent?.trim() || '';

                if (label.includes('posted')) {
                    posted = value;
                } else if (label.includes('uploader')) {
                    uploader = value;
                } else if (label.includes('length')) {
                    const match = value.match(/(\d+)/);
                    if (match) pages = parseInt(match[1]);
                } else if (label.includes('category')) {
                    category = value;
                }
            }

            // Tags from #taglist
            const genres = [];
            let artist = '';
            let parody = '';
            let language = 'english';

            const tagRows = doc.querySelectorAll('#taglist tr');
            for (const row of tagRows) {
                const typeEl = row.querySelector('td.tc');
                const tagType = typeEl?.textContent?.replace(':', '').trim().toLowerCase() || '';
                const tagLinks = row.querySelectorAll('td a');
                const tags = Array.from(tagLinks).map(a => a.textContent?.trim()).filter(Boolean);

                if (tagType === 'artist') {
                    artist = tags.join(', ');
                } else if (tagType === 'parody') {
                    parody = tags.join(', ');
                } else if (tagType === 'language') {
                    const lang = tags.find(t => t !== 'translated');
                    if (lang) language = lang;
                } else if (['female', 'male', 'mixed', 'other'].includes(tagType)) {
                    genres.push(...tags);
                }
            }

            let description = '';
            if (parody) description += `Parody: ${parody}\n`;
            if (uploader) description += `Uploader: ${uploader}\n`;
            if (posted) description += `Posted: ${posted}`;

            return {
                id: mangaId,
                title,
                coverUrl,
                author: artist || uploader || 'Unknown',
                artist: artist || 'Unknown',
                description: description.trim(),
                details: [
                    { label: 'Pages', value: pages },
                    { label: 'Category', value: category },
                    { label: 'Language', value: language.charAt(0).toUpperCase() + language.slice(1) },
                ],
                status: 'completed',
                genres,
                url,
            };
        } catch (e) {
            console.error('[E-Hentai] getMangaDetails failed:', e);
            throw e;
        }
    },

    async getChapterList(mangaId) {
        // E-Hentai galleries are single chapters (the whole gallery)
        return [{
            id: mangaId,
            title: 'Full Gallery',
            chapterNumber: 1,
            url: `${BASE_URL}/g/${mangaId}/`,
        }];
    },

    async getChapterPages(chapterId) {
        try {
            // Direct viewer page method - MPV requires signup
            console.log(`[E-Hentai] Fetching chapter pages for: ${chapterId}`);
            return await getChapterPagesLegacy(chapterId);
        } catch (e) {
            console.error('[E-Hentai] getChapterPages failed:', e);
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

            // ============================================
            // PHASE 1: Collect viewer URLs from gallery (parallel with rate limiting)
            // ============================================
            const allViewerUrls = [];

            console.log(`[E-Hentai] [Streaming] Phase 1: Fetching first page to get total...`);

            // Helper function to extract viewer URLs from gallery HTML
            const extractViewerUrls = (galleryHtml) => {
                const doc = parseHTMLDoc(galleryHtml);
                const urls = [];
                const viewerLinks = doc.querySelectorAll('div#gdt a[href*="/s/"]');
                for (const link of viewerLinks) {
                    let href = link.getAttribute('href');
                    if (href) {
                        urls.push(href.startsWith('http') ? href : BASE_URL + href);
                    }
                }
                return { urls, doc };
            };

            // Helper function to get total page count from pagination
            const getTotalPages = (doc) => {
                const paginationLinks = doc.querySelectorAll('table.ptt td a');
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

            // Fetch first page to get total page count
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

            // Check cancellation
            if (typeof isStreamingCancelled === 'function' && isStreamingCancelled()) {
                console.log('[E-Hentai] [Streaming] Cancelled');
                sendStreamingPages([], true, 0);
                return;
            }

            // Fetch remaining pages in parallel batches (rate limited)
            if (totalPages > 1) {
                const pageNumbers = [];
                for (let i = 1; i < totalPages; i++) {
                    pageNumbers.push(i);
                }

                const BATCH_SIZE = 5; // Limit concurrency to avoid rate limiting
                const DELAY_MS = 500; // Delay between batches

                for (let i = 0; i < pageNumbers.length; i += BATCH_SIZE) {
                    // Check cancellation
                    if (typeof isStreamingCancelled === 'function' && isStreamingCancelled()) {
                        console.log('[E-Hentai] [Streaming] Cancelled');
                        sendStreamingPages(allViewerUrls, true, allViewerUrls.length);
                        return;
                    }

                    const batch = pageNumbers.slice(i, i + BATCH_SIZE);
                    const batchResults = await Promise.all(batch.map(async (pageNum) => {
                        try {
                            const url = `${baseGalleryUrl}?p=${pageNum}`;
                            const response = await serverFetch(url);
                            if (!response.ok) return [];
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

                    // Send progress update
                    sendStreamingPages(allViewerUrls, false, null);

                    // Wait before next batch (rate limiting)
                    if (i + BATCH_SIZE < pageNumbers.length) {
                        await new Promise(r => setTimeout(r, DELAY_MS));
                    }
                }
            }

            console.log(`[E-Hentai] [Streaming] Phase 1 complete: ${allViewerUrls.length} viewer URLs`);

            if (allViewerUrls.length === 0) {
                sendStreamingPages([], true, 0);
                return;
            }

            // ============================================
            // PHASE 2: Return viewer URLs directly
            // getImageUrl will resolve to image URLs on-demand (lazy resolution)
            // This avoids expired keystamp issues!
            // ============================================
            sendStreamingPages(allViewerUrls, true, allViewerUrls.length);
            console.log(`[E-Hentai] [Streaming] Complete: ${allViewerUrls.length} viewer URLs (lazy resolution)`);

        } catch (e) {
            console.error('[E-Hentai] [Streaming] Error:', e);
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

            // If it's already a direct image URL, return as-is
            if (pageUrl.includes('/h/') || pageUrl.match(/\.(jpg|jpeg|png|gif|webp)$/i)) {
                return pageUrl;
            }

            // Fetch the viewer page to extract image URL
            const response = await serverFetch(pageUrl);
            if (!response.ok) {
                throw new Error(`Failed to load viewer page: ${response.status}`);
            }

            const html = await response.text();
            const doc = parseHTMLDoc(html);

            const imgEl = doc.querySelector('img#img');
            const imgSrc = imgEl?.getAttribute('src');

            if (!imgSrc) {
                throw new Error('Image element not found');
            }

            console.log(`[E-Hentai] Resolved: ${imgSrc}`);
            return imgSrc;
        } catch (e) {
            console.error('[E-Hentai] getImageUrl failed:', e);
            throw e;
        }
    },
};
