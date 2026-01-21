/**
 * WeebCentral source - unique extension
 */

const { delay, parseHTMLDoc, createRateLimiter } = require('../../lib/core/BaseSource');

const BASE_URL = 'https://weebcentral.com';
const rateLimiter = createRateLimiter(600);

async function fetchPage(url, retries = 2) {
    await rateLimiter.wait();
    try {
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                'Referer': BASE_URL + '/',
            },
        });
        if (response.status === 429) {
            if (retries > 0) { await delay(2000 + Math.random() * 1000); return fetchPage(url, retries - 1); }
            throw new Error('HTTP 429');
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
    } catch (error) {
        if (retries > 0 && error.cause?.code === 'ECONNRESET') { await delay(1000); return fetchPage(url, retries - 1); }
        throw error;
    }
}

function parseMangaList(doc) {
    const items = [], seenIds = new Set();
    for (const article of doc.querySelectorAll('article.bg-base-300, article')) {
        try {
            const link = article.querySelector('section a[href*="/series/"]') || article.querySelector('a[href*="/series/"]');
            if (!link) continue;
            const href = link.href || link.getAttribute('href') || '';
            const match = href.match(/\/series\/([^/]+)/);
            if (!match) continue;
            const id = match[1];
            if (seenIds.has(id)) continue;
            seenIds.add(id);

            let title = article.querySelector('a.link-hover, section:nth-child(2) a')?.textContent?.trim() || `Series ${id}`;
            let coverUrl = article.querySelector('img')?.src || '';
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;

            if (title.length > 2) items.push({ id, title: title.replace(/\s+/g, ' ').trim(), coverUrl, url: href.startsWith('http') ? href : BASE_URL + href });
        } catch { }
    }
    return items;
}

module.exports = {
    getImageHeaders: () => ({ 'Referer': BASE_URL + '/' }),

    getFilters: () => [
        {
            id: 'sort', label: 'Sort By', type: 'select', default: 'Popularity',
            options: [{ value: 'Popularity', label: 'Popularity' }, { value: 'Alphabet', label: 'Alphabet' }, { value: 'Recently+Added', label: 'Recently Added' }, { value: 'Latest+Updates', label: 'Latest Updates' }]
        },
        {
            id: 'status', label: 'Status', type: 'select', default: '',
            options: [{ value: '', label: 'All' }, { value: 'Ongoing', label: 'Ongoing' }, { value: 'Complete', label: 'Complete' }]
        },
        {
            id: 'type', label: 'Type', type: 'select', default: '',
            options: [{ value: '', label: 'All' }, { value: 'Manga', label: 'Manga' }, { value: 'Manhwa', label: 'Manhwa' }, { value: 'Manhua', label: 'Manhua' }]
        },
    ],

    async getPopularManga(page, filters = {}) {
        const offset = (page - 1) * 32;
        let url = `${BASE_URL}/search/data?limit=32&offset=${offset}&sort=${filters.sort || 'Popularity'}&order=Descending&official=Any&display_mode=Full+Display`;
        if (filters.status) url += `&included_status=${filters.status}`;
        if (filters.type) url += `&included_type=${filters.type}`;
        const manga = parseMangaList(parseHTMLDoc(await fetchPage(url)));
        return { manga, hasNextPage: manga.length >= 32 };
    },

    async getLatestManga(page, filters = {}) {
        const offset = (page - 1) * 32;
        let url = `${BASE_URL}/search/data?limit=32&offset=${offset}&sort=${filters.sort || 'Latest+Updates'}&order=Descending&official=Any&display_mode=Full+Display`;
        if (filters.status) url += `&included_status=${filters.status}`;
        if (filters.type) url += `&included_type=${filters.type}`;
        const manga = parseMangaList(parseHTMLDoc(await fetchPage(url)));
        return { manga, hasNextPage: manga.length >= 32 };
    },

    async searchManga(query, page) {
        const offset = (page - 1) * 32;
        const manga = parseMangaList(parseHTMLDoc(await fetchPage(`${BASE_URL}/search/data?limit=32&offset=${offset}&text=${encodeURIComponent(query)}&sort=Best+Match&order=Descending&official=Any&display_mode=Full+Display`)));
        return { manga, hasNextPage: manga.length >= 32 };
    },

    async getMangaDetails(mangaId) {
        const url = `${BASE_URL}/series/${mangaId}`;
        const doc = parseHTMLDoc(await fetchPage(url));

        const title = doc.querySelector('h1')?.textContent?.trim() || doc.querySelector('meta[property="og:title"]')?.content?.split('|')[0]?.trim() || mangaId;
        let coverUrl = doc.querySelector('meta[property="og:image"]')?.content || doc.querySelector('picture img')?.src || '';
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;

        const author = doc.querySelector('a[href*="author="]')?.textContent?.trim() || 'Unknown';
        let description = '';
        for (const el of doc.querySelectorAll('strong, h3')) {
            if (el.textContent?.trim() === 'Description' && el.nextElementSibling) { description = el.nextElementSibling.textContent?.trim() || ''; break; }
        }
        if (!description) description = doc.querySelector('meta[property="og:description"]')?.content || '';

        let status = 'unknown';
        const bodyText = doc.body?.textContent?.toLowerCase() || '';
        if (bodyText.includes('status') && bodyText.includes('ongoing')) status = 'ongoing';
        else if (bodyText.includes('status') && bodyText.includes('completed')) status = 'completed';

        const genres = Array.from(doc.querySelectorAll('a[href*="tag="]')).map(t => t.textContent?.trim()).filter(Boolean);

        return { id: mangaId, title, coverUrl, author, artist: author, description, status, genres, url };
    },

    async getChapterList(mangaId) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/series/${mangaId}/full-chapter-list`));
        const chapters = [], seenIds = new Set();

        for (const link of doc.querySelectorAll('a[href*="/chapters/"]')) {
            const href = link.href || link.getAttribute('href') || '';
            const match = href.match(/\/chapters\/([^\/\?]+)/);
            if (!match) continue;
            const chapterId = match[1];
            if (seenIds.has(chapterId)) continue;
            seenIds.add(chapterId);

            let text = '';
            for (const span of link.querySelectorAll('span')) {
                if ((span.className || '').includes('grow')) { text = span.querySelector('span')?.textContent?.trim() || ''; break; }
            }
            const chapterMatch = text.match(/chapter\s*([\d.]+)/i);
            const chapterNumber = chapterMatch ? parseFloat(chapterMatch[1]) : chapters.length + 1;
            chapters.push({ id: chapterId, title: text || `Chapter ${chapterNumber}`, chapterNumber, url: href.startsWith('http') ? href : BASE_URL + href });
        }
        return chapters.sort((a, b) => b.chapterNumber - a.chapterNumber);
    },

    async getChapterPages(chapterId) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/chapters/${chapterId}/images?reading_style=long_strip`));
        const pages = [];
        for (const img of doc.querySelectorAll('img[alt^="Page"], img')) {
            let src = img.src || '';
            const alt = img.alt || '';
            if (!alt.startsWith('Page') && !src.includes('planeptune')) continue;
            if (src.startsWith('//')) src = 'https:' + src;
            if (src.includes('http')) pages.push(src);
        }
        return pages;
    },

    normalizeTachiURL: (rawId) => { const m = rawId.match(/(?:series\/)?([^\/]+)/); return m ? m[1] : rawId; },
    getTachiyomiSourceNames: () => ['Weeb Central', 'WeebCentral', 'weebcentral'],
};
