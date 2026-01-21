/**
 * NHentai source - unique extension
 * Uses gallery-based structure with page conversion logic
 */

const { delay, parseHTMLDoc, createRateLimiter } = require('../../lib/core/BaseSource');

const BASE_URL = 'https://nhentai.net';
const THUMB_CDN = 'https://t3.nhentai.net';
const IMAGE_CDN = 'https://i3.nhentai.net';

const rateLimiter = createRateLimiter(500);

// ============================================================
// HTTP Client with Cloudflare Handling
// ============================================================

async function fetchPage(url, retries = 2, useBrowser = false) {
    await rateLimiter.wait();

    if (useBrowser && typeof browserFetch === 'function') {
        console.log('[NHentai] Using browserFetch for:', url);
        const response = await browserFetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}: browserFetch failed`);
        return response.text();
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
                console.warn(`[NHentai] Rate limited, waiting 2s...`);
                await delay(2000 + Math.random() * 1000);
                return fetchPage(url, retries - 1);
            }
            throw new Error('HTTP 429: Too Many Requests');
        }

        if (response.status === 522 || response.status === 403 || response.status === 401 || response.status === 503) {
            let body = '';
            try { body = await response.text(); } catch { }

            if (body.includes('cf-browser-verification') || body.includes('Just a moment') || response.status === 522) {
                if (typeof browserFetch === 'function') {
                    console.log('[NHentai] Cloudflare detected, using browserFetch...');
                    return fetchPage(url, retries, true);
                }
                if (typeof requestCloudflareSession === 'function') {
                    console.log('[NHentai] Requesting Cloudflare session...');
                    const result = await requestCloudflareSession(url);
                    if (result.success) {
                        await delay(500);
                        return fetchPage(url, retries);
                    }
                }
            }
            throw new Error(`HTTP ${response.status}: Cloudflare or server error`);
        }

        if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        return response.text();
    } catch (error) {
        if (retries > 0 && typeof browserFetch === 'function') {
            console.log('[NHentai] Connection error, trying browserFetch:', error.message);
            return fetchPage(url, retries - 1, true);
        }
        if (retries > 0 && error.cause?.code === 'ECONNRESET') {
            await delay(1000);
            return fetchPage(url, retries - 1);
        }
        throw error;
    }
}

// ============================================================
// Parsing Helpers
// ============================================================

function parseGalleryList(doc) {
    const items = [];
    const seenIds = new Set();

    for (const gallery of doc.querySelectorAll('.gallery')) {
        try {
            const linkEl = gallery.querySelector('a.cover[href*="/g/"]');
            if (!linkEl) continue;

            const href = linkEl.href || linkEl.getAttribute('href') || '';
            const match = href.match(/\/g\/(\d+)/);
            if (!match) continue;

            const id = match[1];
            if (seenIds.has(id)) continue;
            seenIds.add(id);

            const imgEl = gallery.querySelector('img');
            const captionEl = gallery.querySelector('.caption');
            const title = captionEl?.textContent?.trim() || `Gallery ${id}`;

            let coverUrl = imgEl?.getAttribute('data-src') || imgEl?.src || '';
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;

            if (coverUrl) {
                items.push({ id, title: title.replace(/\s+/g, ' ').trim(), coverUrl, url: `${BASE_URL}/g/${id}/` });
            }
        } catch { }
    }
    return items;
}

function hasNextPage(doc) {
    return !!doc.querySelector('.pagination a.next');
}

// ============================================================
// Exports
// ============================================================

module.exports = {
    normalizeTachiURL(rawId, title) {
        const match = rawId.match(/(\d{5,7})/);
        return match ? match[1] : rawId;
    },

    getTachiyomiSourceNames: () => ['nhentai', 'NHentai', 'nHentai'],

    getImageHeaders: () => ({ 'Referer': BASE_URL + '/' }),

    getFilters: () => [
        {
            id: 'sort', label: 'Sort By', type: 'select', default: '',
            options: [
                { value: '', label: 'Recent' },
                { value: 'popular-today', label: 'Popular Today' },
                { value: 'popular-week', label: 'Popular This Week' },
                { value: 'popular', label: 'Popular All Time' },
            ],
        },
    ],

    async getPopularManga(page, filters = {}) {
        const sort = filters.sort || 'popular';
        let url = `${BASE_URL}/search/?q=english&page=${page}`;
        if (sort) url += `&sort=${sort}`;

        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
    },

    async getLatestManga(page, filters = {}) {
        const sort = filters.sort || '';
        let url = `${BASE_URL}/search/?q=english&page=${page}`;
        if (sort) url += `&sort=${sort}`;

        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
    },

    async searchManga(query, page, filters = {}) {
        const sort = filters.sort || '';
        let url = `${BASE_URL}/search/?q=${encodeURIComponent(query)}&page=${page}`;
        if (sort) url += `&sort=${sort}`;

        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
    },

    async getMangaDetails(mangaId) {
        const url = `${BASE_URL}/g/${mangaId}/`;
        const doc = parseHTMLDoc(await fetchPage(url));

        const title = doc.querySelector('h1.title .pretty')?.textContent?.trim() || `Gallery ${mangaId}`;
        let coverUrl = doc.querySelector('#cover img')?.getAttribute('data-src') || doc.querySelector('#cover img')?.src || '';
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;

        let artist = '', group = '', parody = '', language = 'english', pageCount = 0, category = '';
        const genres = [];

        for (const container of doc.querySelectorAll('#tags .tag-container')) {
            const fieldText = container.textContent?.toLowerCase() || '';
            const tags = Array.from(container.querySelectorAll('.tag .name')).map(el => el.textContent?.trim()).filter(Boolean);

            if (fieldText.includes('parodies:')) parody = tags.join(', ');
            else if (fieldText.includes('tags:')) genres.push(...tags);
            else if (fieldText.includes('artists:')) artist = tags.join(', ');
            else if (fieldText.includes('groups:')) group = tags.join(', ');
            else if (fieldText.includes('languages:')) { const lang = tags.find(t => t !== 'translated'); if (lang) language = lang; }
            else if (fieldText.includes('categories:')) category = tags.join(', ');
            else if (fieldText.includes('pages:')) { pageCount = parseInt(container.querySelector('.tag .name')?.textContent || '0', 10); }
        }

        return {
            id: mangaId, title, coverUrl,
            author: artist || group || 'Unknown',
            artist: artist || 'Unknown',
            description: parody ? `Parody: ${parody}` : '',
            details: [
                { label: 'Pages', value: pageCount },
                { label: 'Language', value: language.charAt(0).toUpperCase() + language.slice(1) },
                { label: 'Category', value: category },
            ],
            status: 'completed', genres, url
        };
    },

    async getChapterList(mangaId) {
        return [{ id: mangaId, title: 'Full Gallery', chapterNumber: 1, url: `${BASE_URL}/g/${mangaId}/1/` }];
    },

    async getChapterPages(chapterId) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/g/${chapterId}/`));
        const pages = [];

        for (const thumb of doc.querySelectorAll('.thumb-container .gallerythumb img.lazyload')) {
            let thumbUrl = thumb.getAttribute('data-src') || thumb.src || '';

            if (thumbUrl.startsWith('data:')) {
                const noscript = thumb.closest('.thumb-container')?.querySelector('noscript');
                if (noscript) {
                    const match = noscript.innerHTML.match(/src="([^"]+)"/);
                    if (match) thumbUrl = match[1];
                }
            }
            if (thumbUrl.startsWith('//')) thumbUrl = 'https:' + thumbUrl;
            if (!thumbUrl || thumbUrl.startsWith('data:')) continue;

            // Fix doubled extensions and convert thumbnail to full image
            let fullUrl = thumbUrl.replace(/\.(jpg|png|gif|webp)\.\1$/i, '.$1');
            fullUrl = fullUrl
                .replace(/\/\/t(\d+)\.nhentai\.net/, '//i$1.nhentai.net')
                .replace(/(\d+)t\.(jpg|png|gif|webp)(?:\.(jpg|png|gif|webp))*$/i, '$1.$2');
            pages.push(fullUrl);
        }
        return pages;
    },
};
