/**
 * HentaiForce source - unique extension
 */

const { delay, parseHTMLDoc, createRateLimiter, fixUrl } = require('../../lib/core/BaseSource');

const BASE_URL = 'https://hentaiforce.net';
const IMAGE_CDN = 'https://m1.hentaiforce.me';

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
            throw new Error('HTTP 429: Too Many Requests');
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        return response.text();
    } catch (error) {
        if (retries > 0 && error.cause?.code === 'ECONNRESET') { await delay(1000); return fetchPage(url, retries - 1); }
        throw error;
    }
}

function parseGalleryList(doc) {
    const items = [], seenIds = new Set();
    const containers = doc.querySelectorAll('.gallery');

    for (const item of containers) {
        try {
            const linkEl = item.querySelector('a[href*="/view/"]');
            if (!linkEl) continue;
            const href = linkEl.href || linkEl.getAttribute('href') || '';
            const match = href.match(/\/view\/(\d+)/);
            if (!match) continue;
            const id = match[1];
            if (seenIds.has(id)) continue;
            seenIds.add(id);

            let title = '';
            for (const sel of ['.gallery-name h2 a', '.gallery-name h2', '.caption']) {
                const el = item.querySelector(sel);
                if (el?.textContent?.trim()) { title = el.textContent.trim(); break; }
            }
            if (!title) title = linkEl.getAttribute('title') || item.querySelector('img')?.alt || `Gallery ${id}`;

            let coverUrl = item.querySelector('img')?.getAttribute('data-src') || item.querySelector('img')?.src || '';
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
            else if (coverUrl.startsWith('/')) coverUrl = IMAGE_CDN + coverUrl;

            if (coverUrl) items.push({ id, title: title.replace(/\s+/g, ' ').trim(), coverUrl, url: href.startsWith('http') ? href : BASE_URL + href });
        } catch { }
    }
    return items;
}

function hasNextPage(doc) {
    const pagination = doc.querySelector('.pagination');
    if (!pagination) return false;
    return !!pagination.querySelector('a.next, a[rel="next"]') || Array.from(pagination.querySelectorAll('a')).some(l => l.textContent?.toLowerCase().includes('next'));
}

module.exports = {
    getImageHeaders: () => ({ 'Referer': BASE_URL + '/' }),

    async getPopularManga(page) {
        const url = page === 1 ? BASE_URL : `${BASE_URL}/?page=${page}`;
        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
    },

    async getLatestManga(page) {
        const url = page === 1 ? BASE_URL : `${BASE_URL}/?page=${page}`;
        const doc = parseHTMLDoc(await fetchPage(url));
        return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
    },

    async searchManga(query, page) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/search?q=${encodeURIComponent(query)}&page=${page}`));
        return { manga: parseGalleryList(doc), hasNextPage: hasNextPage(doc) };
    },

    async getMangaDetails(mangaId) {
        const url = `${BASE_URL}/view/${mangaId}`;
        const doc = parseHTMLDoc(await fetchPage(url));

        const title = doc.querySelector('h1')?.textContent?.trim() || `Gallery ${mangaId}`;
        let coverUrl = doc.querySelector('#gallery-main-cover img')?.getAttribute('data-src') || doc.querySelector('#gallery-main-cover img')?.src || '';
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;

        let artist = '', group = '', language = 'english', pageCount = 0;
        const genres = [];

        for (const container of doc.querySelectorAll('.tag-container')) {
            const fieldName = container.textContent?.toLowerCase() || '';
            const tags = Array.from(container.querySelectorAll('.tag-btn')).map(btn => {
                const badge = btn.querySelector('.badge'); if (badge) badge.remove();
                return btn.textContent?.trim();
            }).filter(Boolean);

            if (fieldName.includes('tags:')) genres.push(...tags);
            else if (fieldName.includes('artists:')) artist = tags.join(', ');
            else if (fieldName.includes('groups:')) group = tags.join(', ');
            else if (fieldName.includes('languages:')) language = tags.find(t => t !== 'translated') || 'english';
        }

        const pageCountEl = Array.from(doc.querySelectorAll('.tag-container')).find(el => el.textContent?.includes('Pages:'));
        if (pageCountEl) { const m = pageCountEl.textContent.match(/Pages:\s*(\d+)/); if (m) pageCount = parseInt(m[1], 10); }

        return {
            id: mangaId, title, coverUrl, author: artist || group || 'Unknown', artist: artist || 'Unknown', description: '',
            details: [{ label: 'Pages', value: pageCount }, { label: 'Language', value: language.charAt(0).toUpperCase() + language.slice(1) }],
            status: 'completed', genres, url
        };
    },

    async getChapterList(mangaId) {
        return [{ id: mangaId, title: 'Full Gallery', chapterNumber: 1, url: `${BASE_URL}/view/${mangaId}/1` }];
    },

    async getChapterPages(chapterId) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/view/${chapterId}`));
        const coverUrl = doc.querySelector('#gallery-main-cover img')?.getAttribute('data-src') || doc.querySelector('#gallery-main-cover img')?.src || '';
        const dataIdMatch = coverUrl.match(/\/img\/(\d+)-/);
        if (!dataIdMatch) return [];

        const dataId = dataIdMatch[1];
        const pageCount = doc.querySelectorAll('#gallery-pages .single-thumb img').length;
        const pages = [];
        for (let i = 1; i <= pageCount; i++) pages.push(`${IMAGE_CDN}/img/${dataId}-${i}.jpg`);
        return pages;
    },

    normalizeTachiURL: (rawId) => { const m = rawId.match(/(\d+)/); return m ? m[1] : rawId; },
    getTachiyomiSourceNames: () => ['HentaiForce', 'Hentai Force', 'hentaiforce'],
};
