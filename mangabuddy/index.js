const BASE_URL = 'https://mangabuddy.com';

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

    // MangaBuddy uses .book-item or .list .thumb-item-flow for manga cards
    const mangaCards = doc.querySelectorAll('.book-item, .thumb-item-flow');

    for (const card of mangaCards) {
        try {
            const link = card.querySelector('a[href]');
            if (!link) continue;

            const href = link.getAttribute('href') || '';

            // Extract manga slug from URL like /manga-slug
            const match = href.match(/^\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i) ||
                href.match(/mangabuddy\.com\/([a-z0-9][a-z0-9-]*[a-z0-9])$/i);
            if (!match) continue;

            const id = match[1];

            // Skip non-manga pages
            if (['latest', 'popular', 'search', 'genres', 'authors', 'users', 'home', 'top', 'status'].includes(id)) continue;

            if (seenIds.has(id)) continue;

            const img = card.querySelector('img');
            if (!img) continue;

            // Prioritize data-src over src (src often contains .gif placeholder)
            let coverUrl = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
            if (!coverUrl) continue;
            // Skip placeholder .gif images
            if (coverUrl.includes('x.gif') || coverUrl.includes('mgcdn.xyz')) continue;
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
            else if (!coverUrl.startsWith('http') && coverUrl.startsWith('/')) coverUrl = BASE_URL + coverUrl;

            // Get title from .title, h3, or img alt
            let title = '';
            const titleEl = card.querySelector('.title, h3, .book-title');
            if (titleEl) {
                title = titleEl.textContent?.trim() || '';
            }
            if (!title) {
                title = img.getAttribute('alt')?.trim() || '';
            }

            if (!title || title.length < 2) continue;

            seenIds.add(id);

            items.push({
                id,
                title,
                coverUrl,
                url: href.startsWith('http') ? href : BASE_URL + href,
            });
        } catch (e) {
            console.error('Error parsing manga item:', e);
        }
    }

    // Fallback: parse any anchor with img pointing to manga
    if (items.length === 0) {
        const allLinks = doc.querySelectorAll('a[href]');
        for (const link of allLinks) {
            try {
                const href = link.getAttribute('href') || '';
                const match = href.match(/^\/([a-z0-9][a-z0-9-]+)$/i);
                if (!match) continue;

                const id = match[1];
                if (['latest', 'popular', 'search', 'genres', 'authors', 'users', 'home', 'top', 'status'].includes(id)) continue;
                if (seenIds.has(id)) continue;

                const img = link.querySelector('img');
                if (!img) continue;

                // Prioritize data-src over src (src often contains .gif placeholder)
                let coverUrl = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
                if (!coverUrl) continue;
                // Skip placeholder .gif images
                if (coverUrl.includes('x.gif') || coverUrl.includes('mgcdn.xyz')) continue;
                if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
                else if (!coverUrl.startsWith('http') && coverUrl.startsWith('/')) coverUrl = BASE_URL + coverUrl;

                let title = img.getAttribute('alt')?.trim() || '';
                if (!title || title.length < 2) continue;

                seenIds.add(id);
                items.push({
                    id,
                    title,
                    coverUrl,
                    url: BASE_URL + href,
                });
            } catch (e) {
                console.error('Error in fallback parsing:', e);
            }
        }
    }

    return items;
}

function hasNextPage(doc, currentPage) {
    // Check for pagination links
    const paginationLinks = doc.querySelectorAll('.pagination a, .page-link, a[href*="page="]');
    for (const link of paginationLinks) {
        const href = link.getAttribute('href') || '';
        const match = href.match(/page=(\d+)/);
        if (match && parseInt(match[1]) > currentPage) {
            return true;
        }
    }

    // Check for "Next" button
    const nextBtn = doc.querySelector('.pagination .next:not(.disabled), a[rel="next"]');
    if (nextBtn) return true;

    return false;
}

// Standalone function to parse chapters from HTML (can handle both API select/option format and anchor format)
function parseChaptersFromHTML(html, mangaSlug) {
    const doc = parseHTMLDoc(html);
    const chapters = [];
    const seenChapterIds = new Set();

    // First try to parse select/option format (API response format)
    // Format: <select><option value="/manga-slug/chapter-X">Chapter X</option></select>
    const chapterSelect = doc.querySelector('select.chapter-select, select[chosen]');
    if (chapterSelect) {
        const options = chapterSelect.querySelectorAll('option[value*="/chapter"]');
        console.log(`[MangaBuddy] Found ${options.length} chapters in select dropdown`);

        let orderIndex = 0;
        for (const option of options) {
            const href = option.getAttribute('value') || '';
            const title = option.textContent?.trim() || '';

            // Extract chapter identifier from URL like /martial-peak/chapter-3862 or /martial-peak/chapter-3498-5
            const chapterMatch = href.match(/\/chapter[- ]?([\d.]+[a-z0-9-]*)/i) ||
                href.match(/\/chapter([\d]+)/i);
            if (!chapterMatch) continue;

            const chapterIdent = chapterMatch[1];
            const numMatch = chapterIdent.match(/^([\d.]+)/);
            const chapterNumber = numMatch ? parseFloat(numMatch[1]) : orderIndex;

            // Build chapter ID from the path
            const pathMatch = href.match(/\/([^\/]+\/[^\/]+)$/);
            const chapterId = pathMatch ? pathMatch[1] : `${mangaSlug}/chapter-${chapterIdent}`;

            if (seenChapterIds.has(chapterId)) continue;
            seenChapterIds.add(chapterId);

            const chapterUrl = href.startsWith('http') ? href : BASE_URL + href;

            chapters.push({
                id: chapterId,
                title: title || `Chapter ${chapterIdent}`,
                chapterNumber: chapterNumber,
                url: chapterUrl,
                _orderIndex: orderIndex,
            });
            orderIndex++;
        }

        if (chapters.length > 0) {
            chapters.sort((a, b) => a._orderIndex - b._orderIndex);
            for (const ch of chapters) delete ch._orderIndex;
            return chapters;
        }
    }

    // Fallback: Parse anchor links (original page format)
    let chapterContainer = doc.querySelector('#chapter-list, ul.chapter-list, .list-chapters, .chapters-list');
    if (!chapterContainer) {
        const sectionsWithChapters = doc.querySelectorAll('section, .section');
        for (const section of sectionsWithChapters) {
            const header = section.querySelector('h2, h3, .section-header');
            if (header && header.textContent?.toLowerCase().includes('chapter')) {
                chapterContainer = section;
                break;
            }
        }
    }

    let chapterLinks = chapterContainer
        ? chapterContainer.querySelectorAll('a[href*="/chapter"]')
        : doc.querySelectorAll('a[href*="/chapter"]');

    let orderIndex = 0;
    for (const link of chapterLinks) {
        const href = link.getAttribute('href') || '';
        if (!href.includes(`/${mangaSlug}/`)) continue;

        // Match chapter patterns including alphanumeric
        const chapterMatch = href.match(/\/chapter[- ]?([\d.]+[a-z0-9-]*)/i) ||
            href.match(/vol[- ]?\d+[- ]chapter[- ]?([\d.]+[a-z0-9-]*)/i);
        if (!chapterMatch) continue;

        const chapterIdent = chapterMatch[1];
        const numMatch = chapterIdent.match(/^([\d.]+)/);
        const chapterNumber = numMatch ? parseFloat(numMatch[1]) : 0;

        const pathMatch = href.match(/\/([^\/]+\/[^\/]+)$/);
        const chapterId = pathMatch ? pathMatch[1] : `${mangaSlug}/chapter-${chapterIdent}`;

        if (seenChapterIds.has(chapterId)) continue;
        seenChapterIds.add(chapterId);

        let uploadDate;
        const parent = link.closest('li, .chapter-item, tr');
        if (parent) {
            const dateEl = parent.querySelector('.chapter-update, .time, time, .date');
            if (dateEl) {
                const dateText = dateEl.textContent?.trim() || dateEl.getAttribute('datetime') || '';
                const parsed = Date.parse(dateText);
                if (!isNaN(parsed)) uploadDate = parsed;
            }
        }

        const chapterUrl = href.startsWith('http') ? href : BASE_URL + href;

        chapters.push({
            id: chapterId,
            title: `Chapter ${chapterIdent}`,
            chapterNumber: chapterNumber || orderIndex,
            url: chapterUrl,
            uploadDate: uploadDate || undefined,
            _orderIndex: orderIndex,
        });
        orderIndex++;
    }

    // Keep original DOM order (newest first on website)
    chapters.sort((a, b) => a._orderIndex - b._orderIndex);
    for (const ch of chapters) delete ch._orderIndex;

    return chapters;
}

module.exports = {
    getImageHeaders() {
        return {
            'Referer': BASE_URL + '/',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        };
    },

    async getPopularManga(page) {
        const url = `${BASE_URL}/search?status=all&sort=views&page=${page}`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseMangaList(doc),
            hasNextPage: hasNextPage(doc, page),
        };
    },

    async getLatestManga(page) {
        const url = `${BASE_URL}/latest?page=${page}`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseMangaList(doc),
            hasNextPage: hasNextPage(doc, page),
        };
    },

    async searchManga(query, page) {
        const url = `${BASE_URL}/search?q=${encodeURIComponent(query)}&page=${page}`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseMangaList(doc),
            hasNextPage: hasNextPage(doc, page),
        };
    },

    async getMangaDetails(mangaId) {
        let url = `${BASE_URL}/${mangaId}`;
        if (mangaId.startsWith('http')) {
            url = mangaId;
        } else if (mangaId.startsWith('/')) {
            url = BASE_URL + mangaId;
        }

        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        // Title from h1 or .name
        let title = '';
        const titleEl = doc.querySelector('h1, .name.box h1, .manga-info h1');
        if (titleEl) {
            title = titleEl.textContent?.trim() || '';
        }
        if (!title) {
            const ogTitle = doc.querySelector('meta[property="og:title"]');
            title = ogTitle?.getAttribute('content')?.replace(/ - MangaBuddy$/i, '').replace(/Read /i, '').trim() || mangaId;
        }

        // Cover from og:image or main poster
        let coverUrl = '';
        const posterImg = doc.querySelector('.img-cover img, .thumb img, .book-img img');
        if (posterImg) {
            // Prioritize data-src over src (src often contains placeholder)
            coverUrl = posterImg.getAttribute('data-src') || posterImg.getAttribute('data-original') || posterImg.getAttribute('src') || '';
        }
        if (!coverUrl || coverUrl.includes('x.gif') || coverUrl.includes('mgcdn.xyz')) {
            const ogImage = doc.querySelector('meta[property="og:image"]');
            coverUrl = ogImage?.getAttribute('content') || '';
        }
        if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
        else if (coverUrl && !coverUrl.startsWith('http')) coverUrl = BASE_URL + (coverUrl.startsWith('/') ? '' : '/') + coverUrl;

        // Description/synopsis
        let description = '';
        const descEl = doc.querySelector('.section-body.summary p, .summary p, .description, .manga-info .content');
        if (descEl) {
            description = descEl.textContent?.trim() || '';
        }
        if (!description) {
            const metaDesc = doc.querySelector('meta[name="description"]');
            description = metaDesc?.getAttribute('content') || '';
        }

        // Genres
        const genres = [];
        const genreLinks = doc.querySelectorAll('a[href*="/genres/"]');
        for (const link of genreLinks) {
            const genre = link.textContent?.trim();
            if (genre && genre.length > 1 && !genres.includes(genre)) {
                genres.push(genre.replace(/,$/, '').trim());
            }
        }

        // Status
        let status = 'unknown';
        const statusLink = doc.querySelector('a[href*="/status/"]');
        if (statusLink) {
            const statusText = statusLink.textContent?.trim().toLowerCase() || '';
            if (statusText.includes('ongoing')) status = 'ongoing';
            else if (statusText.includes('completed')) status = 'completed';
            else if (statusText.includes('hiatus')) status = 'hiatus';
            else status = statusText || 'unknown';
        }

        // Author
        let author = '';
        const authorLink = doc.querySelector('a[href*="/authors/"]');
        if (authorLink) {
            author = authorLink.textContent?.trim() || '';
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
        let url = `${BASE_URL}/${mangaId}`;
        if (mangaId.startsWith('http')) {
            url = mangaId;
        } else if (mangaId.startsWith('/')) {
            url = BASE_URL + mangaId;
        }

        // Extract the manga slug from the ID/URL for filtering
        const mangaSlug = mangaId.replace(/^\//, '').split('/')[0];

        const html = await fetchPage(url);

        // Extract bookId from script: var bookId = 12345;
        const bookIdMatch = html.match(/var\s+bookId\s*=\s*(\d+)/);
        const bookId = bookIdMatch ? bookIdMatch[1] : null;

        console.log(`[MangaBuddy] Found bookId: ${bookId} for ${mangaSlug}`);

        // Try to fetch chapters via AJAX API (this gets ALL chapters)
        if (bookId) {
            try {
                const apiUrl = `${BASE_URL}/api/manga/${bookId}/chapters`;
                console.log(`[MangaBuddy] Fetching chapters from API: ${apiUrl}`);

                const response = await fetch(apiUrl, {
                    headers: {
                        'Accept': 'application/json, text/html, */*',
                        'Referer': url,
                        'X-Requested-With': 'XMLHttpRequest',
                    }
                });

                if (response.ok) {
                    const contentType = response.headers.get('content-type') || '';

                    if (contentType.includes('application/json')) {
                        // JSON response
                        const data = await response.json();
                        console.log(`[MangaBuddy] API returned JSON with ${data.length || 0} chapters`);

                        if (Array.isArray(data) && data.length > 0) {
                            const chapters = [];
                            let orderIndex = 0;

                            for (const ch of data) {
                                const chapterId = ch.slug || ch.id || `${mangaSlug}/chapter-${ch.number}`;
                                const chapterIdent = String(ch.number || ch.chapterNumber || orderIndex);
                                const numMatch = chapterIdent.match(/^([\d.]+)/);
                                const chapterNumber = numMatch ? parseFloat(numMatch[1]) : orderIndex;

                                chapters.push({
                                    id: `${mangaSlug}/${chapterId}`,
                                    title: ch.title || `Chapter ${chapterIdent}`,
                                    chapterNumber: chapterNumber,
                                    url: `${BASE_URL}/${mangaSlug}/${chapterId}`,
                                    uploadDate: ch.uploadDate || ch.created_at ? Date.parse(ch.created_at) : undefined,
                                    _orderIndex: orderIndex,
                                });
                                orderIndex++;
                            }

                            // Keep original API order
                            chapters.sort((a, b) => a._orderIndex - b._orderIndex);
                            for (const ch of chapters) delete ch._orderIndex;

                            return chapters;
                        }
                    } else {
                        // HTML fragment response - parse it
                        const htmlFragment = await response.text();
                        console.log(`[MangaBuddy] API returned HTML fragment (${htmlFragment.length} bytes)`);

                        // Parse chapters from HTML fragment
                        const chapters = parseChaptersFromHTML(htmlFragment, mangaSlug);
                        if (chapters.length > 0) {
                            console.log(`[MangaBuddy] Parsed ${chapters.length} chapters from API HTML`);
                            return chapters;
                        }
                    }
                }
            } catch (e) {
                console.warn(`[MangaBuddy] API fetch failed, falling back to DOM:`, e.message);
            }
        }

        // Fallback: Parse chapters from initial page HTML
        console.log(`[MangaBuddy] Using DOM parsing fallback`);
        return parseChaptersFromHTML(html, mangaSlug);
    },

    async getChapterPages(chapterId) {
        let url;
        if (chapterId.startsWith('http')) {
            url = chapterId;
        } else if (chapterId.startsWith('/')) {
            url = BASE_URL + chapterId;
        } else {
            url = `${BASE_URL}/${chapterId}`;
        }

        const html = await fetchPage(url);
        const pages = [];
        const seen = new Set();

        // PRIMARY METHOD: Extract from window.chapImages
        // MangaBuddy stores all image URLs in a JS variable as a comma-separated string
        // Look for: var defined = "url1,url2,url3"  or  chapImages = "url1,url2,url3"
        const chapImagesMatch = html.match(/chapImages\s*=\s*["']([^"']+)["']/);
        if (chapImagesMatch && chapImagesMatch[1]) {
            const imageUrls = chapImagesMatch[1].split(',');
            for (const imgUrl of imageUrls) {
                let src = imgUrl.trim();
                if (!src) continue;
                if (src.startsWith('//')) src = 'https:' + src;
                if (!src.startsWith('http')) continue;

                // Skip placeholder images
                if (src.includes('x.gif') || src.includes('mgcdn.xyz') || src.includes('loading')) continue;

                if (seen.has(src)) continue;
                seen.add(src);
                pages.push(src);
            }
        }

        // If chapImages found images, return them
        if (pages.length > 0) {
            return pages;
        }

        // FALLBACK 1: Try to find images in DOM
        const doc = parseHTMLDoc(html);
        let imgContainers = doc.querySelectorAll('.chapter-image img, div[id^="img-page"] img, .page-break img, .reading-content img');

        if (imgContainers.length === 0) {
            imgContainers = doc.querySelectorAll('.content-inner img, .viewer-cnt img, .chapter-content img');
        }

        for (const img of imgContainers) {
            // Check both data-src AND src - later images may only have src populated
            let src = img.getAttribute('data-src') || img.getAttribute('data-original') || img.getAttribute('src') || '';
            if (!src) continue;

            // Skip placeholder images
            if (src.includes('x.gif') || src.includes('mgcdn.xyz') || src.includes('loading')) continue;

            if (src.startsWith('//')) src = 'https:' + src;
            if (!src.startsWith('http')) continue;

            // Skip icons, logos, ads
            if (src.includes('logo') || src.includes('icon') || src.includes('avatar') || src.includes('banner') || src.includes('/ad') || src.includes('_ad')) continue;

            if (seen.has(src)) continue;
            seen.add(src);
            pages.push(src);
        }

        if (pages.length > 0) {
            return pages;
        }

        // FALLBACK 2: Regex for CDN patterns
        const cdnRegex = /https?:\/\/[^\s"'<>]*(?:mbbcdn|mbcdns|s\d+\.)[^\s"'<>]+\.(webp|jpg|png|jpeg)/gi;
        const matches = html.match(cdnRegex) || [];

        for (const m of matches) {
            let src = m;
            if (src.includes('logo') || src.includes('icon') || src.includes('avatar') || src.includes('banner') || src.includes('mgcdn.xyz')) continue;
            if (seen.has(src)) continue;
            seen.add(src);
            pages.push(src);
        }

        return pages;
    },

    // Normalize Tachiyomi backup URLs - MangaBuddy uses stable slugs
    async normalizeTachiURL(rawId, title) {
        // Simple hyphenated slug
        return rawId.replace(/^\//, '').split('/')[0];
    },

    // Return Tachiyomi source names that map to this extension
    getTachiyomiSourceNames() {
        return [
            'MangaBuddy',
            'Mangabuddy',
            'mangabuddy'
        ];
    },
};
