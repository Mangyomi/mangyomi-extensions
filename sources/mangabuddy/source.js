/**
 * MangaBuddy source - unique extension
 * Uses API and DOM parsing with fallbacks
 */

const { delay, parseHTMLDoc, createRateLimiter } = require('../../lib/core/BaseSource');

const BASE_URL = 'https://mangabuddy.com';
const rateLimiter = createRateLimiter(500);

async function fetchPage(url, retries = 2) {
    await rateLimiter.wait();
    try {
        const response = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Accept': 'text/html,application/xhtml+xml,*/*', 'Referer': BASE_URL + '/' },
        });
        if (response.status === 429 && retries > 0) { await delay(2000 + Math.random() * 1000); return fetchPage(url, retries - 1); }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
    } catch (error) {
        if (retries > 0 && error.cause?.code === 'ECONNRESET') { await delay(1000); return fetchPage(url, retries - 1); }
        throw error;
    }
}

function parseMangaList(doc) {
    const items = [], seenIds = new Set();
    for (const card of doc.querySelectorAll('.book-item, .thumb-item-flow')) {
        try {
            const link = card.querySelector('a[href]');
            if (!link) continue;
            const href = link.getAttribute('href') || '';
            const match = href.match(/^\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i) || href.match(/mangabuddy\.com\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i);
            if (!match) continue;
            const id = match[1];
            if (['latest', 'popular', 'search', 'genres', 'authors', 'users', 'home', 'top', 'status'].includes(id)) continue;
            if (seenIds.has(id)) continue;

            const img = card.querySelector('img');
            if (!img) continue;
            let coverUrl = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
            if (!coverUrl || coverUrl.includes('x.gif') || coverUrl.includes('mgcdn.xyz')) continue;
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
            else if (!coverUrl.startsWith('http') && coverUrl.startsWith('/')) coverUrl = BASE_URL + coverUrl;

            let title = card.querySelector('.title, h3, .book-title')?.textContent?.trim() || img.getAttribute('alt')?.trim() || '';
            if (!title || title.length < 2) continue;

            seenIds.add(id);
            items.push({ id, title, coverUrl, url: href.startsWith('http') ? href : BASE_URL + href });
        } catch { }
    }
    return items;
}

function hasNextPage(doc, page) {
    for (const link of doc.querySelectorAll('.pagination a, .page-link, a[href*="page="]')) {
        const match = (link.getAttribute('href') || '').match(/page=(\d+)/);
        if (match && parseInt(match[1]) > page) return true;
    }
    return !!doc.querySelector('.pagination .next:not(.disabled), a[rel="next"]');
}

function parseChaptersFromHTML(html, mangaSlug) {
    const doc = parseHTMLDoc(html), chapters = [], seenIds = new Set();
    let chapterContainer = doc.querySelector('#chapter-list, ul.chapter-list, .list-chapters') || doc;
    let orderIndex = 0;

    for (const link of chapterContainer.querySelectorAll('a[href*="/chapter"]')) {
        const href = link.getAttribute('href') || '';
        if (!href.includes(`/${mangaSlug}/`)) continue;
        const chapterMatch = href.match(/\/chapter[- ]?([\d.]+[a-z0-9-]*)/i);
        if (!chapterMatch) continue;
        const chapterIdent = chapterMatch[1], numMatch = chapterIdent.match(/^([\d.]+)/), chapterNumber = numMatch ? parseFloat(numMatch[1]) : orderIndex;
        const pathMatch = href.match(/\/([^\/]+\/[^\/]+)$/);
        const chapterId = pathMatch ? pathMatch[1] : `${mangaSlug}/chapter-${chapterIdent}`;
        if (seenIds.has(chapterId)) continue;
        seenIds.add(chapterId);
        chapters.push({ id: chapterId, title: `Chapter ${chapterIdent}`, chapterNumber, url: href.startsWith('http') ? href : BASE_URL + href, _orderIndex: orderIndex });
        orderIndex++;
    }
    chapters.sort((a, b) => a._orderIndex - b._orderIndex);
    for (const ch of chapters) delete ch._orderIndex;
    return chapters;
}

module.exports = {
    getImageHeaders: () => ({ 'Referer': BASE_URL + '/', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }),

    async getPopularManga(page) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/search?status=all&sort=views&page=${page}`));
        return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc, page) };
    },

    async getLatestManga(page) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/latest?page=${page}`));
        return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc, page) };
    },

    async searchManga(query, page) {
        const doc = parseHTMLDoc(await fetchPage(`${BASE_URL}/search?q=${encodeURIComponent(query)}&page=${page}`));
        return { manga: parseMangaList(doc), hasNextPage: hasNextPage(doc, page) };
    },

    async getMangaDetails(mangaId) {
        let url = mangaId.startsWith('http') ? mangaId : mangaId.startsWith('/') ? BASE_URL + mangaId : `${BASE_URL}/${mangaId}`;
        const doc = parseHTMLDoc(await fetchPage(url));

        let title = doc.querySelector('h1, .name.box h1')?.textContent?.trim() || doc.querySelector('meta[property="og:title"]')?.getAttribute('content')?.replace(/ - MangaBuddy$/i, '') || mangaId;
        let coverUrl = doc.querySelector('.img-cover img, .thumb img')?.getAttribute('data-src') || doc.querySelector('.img-cover img')?.getAttribute('src') || doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
        else if (coverUrl && !coverUrl.startsWith('http')) coverUrl = BASE_URL + coverUrl;

        const description = doc.querySelector('.section-body.summary p, .summary p, .description')?.textContent?.trim() || doc.querySelector('meta[name="description"]')?.getAttribute('content') || '';
        const genres = Array.from(doc.querySelectorAll('a[href*="/genres/"]')).map(l => l.textContent?.trim().replace(/,$/, '')).filter(Boolean);
        let status = 'unknown';
        const statusLink = doc.querySelector('a[href*="/status/"]');
        if (statusLink) { const t = statusLink.textContent?.toLowerCase() || ''; status = t.includes('ongoing') ? 'ongoing' : t.includes('completed') ? 'completed' : 'unknown'; }
        const author = doc.querySelector('a[href*="/authors/"]')?.textContent?.trim() || 'Unknown';

        return { id: mangaId, title, coverUrl, author, artist: author, description, status, genres, url };
    },

    async getChapterList(mangaId) {
        let url = mangaId.startsWith('http') ? mangaId : mangaId.startsWith('/') ? BASE_URL + mangaId : `${BASE_URL}/${mangaId}`;
        const mangaSlug = mangaId.replace(/^\//, '').split('/')[0];
        const html = await fetchPage(url);

        // Try API first
        const bookIdMatch = html.match(/var\s+bookId\s*=\s*(\d+)/);
        if (bookIdMatch) {
            try {
                const apiUrl = `${BASE_URL}/api/manga/${bookIdMatch[1]}/chapters`;
                const response = await fetch(apiUrl, { headers: { 'Accept': 'application/json, text/html, */*', 'Referer': url, 'X-Requested-With': 'XMLHttpRequest' } });
                if (response.ok) {
                    const contentType = response.headers.get('content-type') || '';
                    if (contentType.includes('application/json')) {
                        const data = await response.json();
                        if (Array.isArray(data) && data.length > 0) {
                            return data.map((ch, i) => {
                                const chapterId = ch.slug || ch.id || `${mangaSlug}/chapter-${ch.number}`;
                                const chapterIdent = String(ch.number || ch.chapterNumber || i);
                                const numMatch = chapterIdent.match(/^([\d.]+)/);
                                return { id: `${mangaSlug}/${chapterId}`, title: ch.title || `Chapter ${chapterIdent}`, chapterNumber: numMatch ? parseFloat(numMatch[1]) : i, url: `${BASE_URL}/${mangaSlug}/${chapterId}` };
                            });
                        }
                    } else {
                        const htmlFragment = await response.text();
                        const chapters = parseChaptersFromHTML(htmlFragment, mangaSlug);
                        if (chapters.length > 0) return chapters;
                    }
                }
            } catch { }
        }
        return parseChaptersFromHTML(html, mangaSlug);
    },

    async getChapterPages(chapterId) {
        let url = chapterId.startsWith('http') ? chapterId : chapterId.startsWith('/') ? BASE_URL + chapterId : `${BASE_URL}/${chapterId}`;
        const html = await fetchPage(url);
        const pages = [], seen = new Set();

        // Primary: chapImages variable
        const chapImagesMatch = html.match(/chapImages\s*=\s*["']([^"']+)["']/);
        if (chapImagesMatch?.[1]) {
            for (const img of chapImagesMatch[1].split(',')) {
                let src = img.trim();
                if (!src) continue;
                if (src.startsWith('//')) src = 'https:' + src;
                if (!src.startsWith('http') || src.includes('x.gif') || src.includes('mgcdn.xyz') || seen.has(src)) continue;
                seen.add(src); pages.push(src);
            }
        }
        if (pages.length > 0) return pages;

        // Fallback: DOM
        const doc = parseHTMLDoc(html);
        for (const img of doc.querySelectorAll('.chapter-image img, div[id^="img-page"] img, .reading-content img')) {
            let src = img.getAttribute('data-src') || img.getAttribute('src') || '';
            if (!src || src.includes('x.gif') || src.includes('mgcdn.xyz') || !src.startsWith('http') || seen.has(src)) continue;
            seen.add(src); pages.push(src);
        }
        return pages;
    },

    normalizeTachiURL: (rawId) => rawId.replace(/^\//, '').split('/')[0],
    getTachiyomiSourceNames: () => ['MangaBuddy', 'Mangabuddy', 'mangabuddy'],
};
