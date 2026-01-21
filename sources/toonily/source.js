/**
 * Toonily source - unique extension
 */

const { delay, parseHTMLDoc, normalizeSlug, createRateLimiter } = require('../../lib/core/BaseSource');

const BASE_URL = 'https://toonily.me';
const rateLimiter = createRateLimiter(600);

async function fetchPage(url, retries = 2) {
    await rateLimiter.wait();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    try {
        const response = await fetch(url, {
            signal: controller.signal,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Referer': BASE_URL + '/',
            },
        });
        clearTimeout(timeoutId);
        if (response.status === 429 && retries > 0) { await delay(2000 + Math.random() * 1000); return fetchPage(url, retries - 1); }
        if ((response.status === 503 || response.status === 504) && retries > 0) { await delay(1000); return fetchPage(url, retries - 1); }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
    } catch (error) {
        clearTimeout(timeoutId);
        if ((error.name === 'AbortError' || error.cause?.code === 'ECONNRESET') && retries > 0) { await delay(1000); return fetchPage(url, retries - 1); }
        throw error;
    }
}

function parseMangaList(doc) {
    const items = [];
    for (const el of doc.querySelectorAll('.book-item')) {
        const titleEl = el.querySelector('.meta .title h3 a');
        if (!titleEl) continue;
        const href = titleEl.getAttribute('href');
        const id = href.replace(/^\/+|\/+$/g, '');
        const title = titleEl.textContent.trim();
        let coverUrl = el.querySelector('.thumb img')?.getAttribute('data-src') || el.querySelector('.thumb img')?.src || '';
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
        items.push({ id, title, coverUrl });
    }
    return items;
}

function hasNextPage(doc) { return !!doc.querySelector('.paginator a[rel="next"]'); }

module.exports = {
    name: "Toonily", lang: "en", baseUrl: BASE_URL,

    normalizeTachiURL(rawId, title) {
        if (title) return normalizeSlug(title.toLowerCase().replace(/['']/g, '').replace(/\.(\d)/g, '-$1').replace(/[^\w\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, ''));
        return rawId;
    },

    getImageHeaders: () => ({ 'Referer': BASE_URL + '/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }),

    getFilters: () => [
        {
            id: 'sort', label: 'Order By', type: 'select', default: 'popular',
            options: [{ value: 'popular', label: 'Popular' }, { value: 'latest', label: 'Latest Updates' }, { value: 'newest', label: 'Newest' }, { value: 'top-day', label: 'Top Day' }, { value: 'top-week', label: 'Top Week' }]
        },
        {
            id: 'status', label: 'Status', type: 'select', default: 'all',
            options: [{ value: 'all', label: 'All' }, { value: 'Ongoing', label: 'Ongoing' }, { value: 'Completed', label: 'Completed' }]
        },
        {
            id: 'genre', label: 'Genre', type: 'select', default: 'all',
            options: [{ value: 'all', label: 'All Genres' }, { value: 'action', label: 'Action' }, { value: 'comedy', label: 'Comedy' }, { value: 'drama', label: 'Drama' }, { value: 'fantasy', label: 'Fantasy' }, { value: 'romance', label: 'Romance' }]
        },
    ],

    async searchManga(query, page) {
        if (!query) return this.getLatestManga(page);
        const url = page > 1 ? `${BASE_URL}/search/?q=${encodeURIComponent(query)}&status=all&sort=views&page=${page}` : `${BASE_URL}/search?q=${encodeURIComponent(query)}&status=all&sort=views`;
        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
    },

    async getLatestManga(page, filters = {}) {
        const { sort = 'latest', status = 'all', genre = 'all' } = filters;
        let url = genre !== 'all' ? `${BASE_URL}/genres/${genre}?page=${page}` : status !== 'all' ? `${BASE_URL}/status/${status}?page=${page}` : `${BASE_URL}/${sort === 'top-day' ? 'top/day' : sort === 'top-week' ? 'top/week' : sort}?page=${page}`;
        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
    },

    async getPopularManga(page, filters = {}) {
        const { sort = 'popular', status = 'all', genre = 'all' } = filters;
        let url = genre !== 'all' ? `${BASE_URL}/genres/${genre}?page=${page}` : status !== 'all' ? `${BASE_URL}/status/${status}?page=${page}` : `${BASE_URL}/${sort === 'top-day' ? 'top/day' : sort === 'top-week' ? 'top/week' : sort}?page=${page}`;
        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc) };
    },

    async getMangaDetails(mangaId) {
        const url = `${BASE_URL}/${mangaId}`;
        const doc = parseHTMLDoc(await fetchPage(url));

        const title = doc.querySelector('.name.box h1')?.textContent.trim() || 'Unknown';
        let coverUrl = doc.querySelector('.cover img')?.getAttribute('data-src') || doc.querySelector('.cover img')?.src || '';
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;

        const description = doc.querySelector('.section.box.summary .content')?.textContent.trim() || '';
        let author = 'Unknown', status = 'unknown';
        const genres = [];

        for (const p of doc.querySelectorAll('.meta.box p')) {
            const text = p.textContent || '';
            if (text.includes('Authors')) { author = p.querySelector('a')?.textContent.trim() || 'Unknown'; }
            if (text.includes('Status')) { status = text.toLowerCase().includes('ongoing') ? 'ongoing' : text.toLowerCase().includes('completed') ? 'completed' : 'unknown'; }
            if (text.includes('Genres')) { p.querySelectorAll('a').forEach(a => genres.push(a.textContent.trim())); }
        }

        return { id: mangaId, title, coverUrl, author, artist: author, description, status, genres, url };
    },

    async getChapterList(mangaId) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/${mangaId}`));
        const chapters = [];
        for (const el of doc.querySelectorAll('#chapter-list li')) {
            const link = el.querySelector('a');
            if (!link) continue;
            const href = link.getAttribute('href');
            const id = href.startsWith('/') ? href.substring(1) : href;
            const title = link.querySelector('.chapter-title')?.textContent.trim() || 'Chapter';
            const match = title.match(/Chapter\s+(\d+(\.\d+)?)/i);
            const chapterNumber = match ? parseFloat(match[1]) : chapters.length + 1;
            chapters.push({ id, title, chapterNumber, language: 'en', url: href.startsWith('http') ? href : BASE_URL + (href.startsWith('/') ? '' : '/') + href });
        }
        return chapters;
    },

    async getChapterPages(mangaId, chapterId) {
        if (!chapterId) { chapterId = mangaId; mangaId = chapterId.split('/')[0]; }
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/${chapterId}`));
        const pages = [];
        for (const img of doc.querySelectorAll('.chapter-image img')) {
            let src = img.getAttribute('data-src') || img.src;
            if (src && !src.includes('loading.svg')) { if (src.startsWith('//')) src = 'https:' + src; pages.push(src.trim()); }
        }
        return pages;
    },
};
