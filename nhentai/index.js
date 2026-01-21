

const BASE_URL = 'https://nhentai.net';
const THUMB_CDN = 'https://t3.nhentai.net';
const IMAGE_CDN = 'https://i3.nhentai.net';


const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));


let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 500;


async function fetchPage(url, retries = 2, useBrowser = false) {
    const now = Date.now();
    const timeSinceLast = now - lastRequestTime;
    if (timeSinceLast < MIN_REQUEST_INTERVAL) {
        await delay(MIN_REQUEST_INTERVAL - timeSinceLast);
    }
    lastRequestTime = Date.now();

    // Use browserFetch if requested or available
    if (useBrowser && typeof browserFetch === 'function') {
        console.log('[NHentai] Using browserFetch for:', url);
        const response = await browserFetch(url);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: browserFetch failed`);
        }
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
                console.warn(`[NHentai] Rate limited on ${url}, waiting 2s...`);
                await delay(2000 + Math.random() * 1000);
                return fetchPage(url, retries - 1);
            }
            throw new Error('HTTP 429: Too Many Requests');
        }

        // Cloudflare errors - try browserFetch
        if (response.status === 522 || response.status === 403 || response.status === 401 || response.status === 503) {
            console.log(`[NHentai] HTTP ${response.status} detected, trying browserFetch...`);

            // Check response body for Cloudflare challenge
            let body = '';
            try {
                body = await response.text();
            } catch (e) { }

            if (body.includes('cf-browser-verification') || body.includes('Just a moment') ||
                body.includes('Checking your browser') || response.status === 522) {

                // Try browserFetch if available
                if (typeof browserFetch === 'function') {
                    console.log('[NHentai] Cloudflare detected, using browserFetch...');
                    return fetchPage(url, retries, true);
                }

                // Try requestCloudflareSession as fallback
                if (typeof requestCloudflareSession === 'function') {
                    console.log('[NHentai] Requesting Cloudflare session...');
                    const solveResult = await requestCloudflareSession(url);
                    if (solveResult.success) {
                        console.log('[NHentai] Cloudflare solved, retrying...');
                        await delay(500);
                        return fetchPage(url, retries);
                    } else {
                        throw new Error(`Cloudflare challenge failed: ${solveResult.message || 'Unknown error'}`);
                    }
                }
            }

            throw new Error(`HTTP ${response.status}: Cloudflare or server error`);
        }

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        return response.text();
    } catch (error) {
        // On connection errors, try browserFetch
        if (retries > 0 && typeof browserFetch === 'function') {
            console.log('[NHentai] Connection error, trying browserFetch:', error.message);
            return fetchPage(url, retries - 1, true);
        }
        if (retries > 0 && error.cause && (error.cause.code === 'ECONNRESET' || error.cause.code === 'ETIMEDOUT')) {
            await delay(1000);
            return fetchPage(url, retries - 1);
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


function parseGalleryList(doc) {
    const items = [];
    const seenIds = new Set();

    const galleries = doc.querySelectorAll('.gallery');

    for (const gallery of galleries) {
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

            let title = captionEl?.textContent?.trim() || `Gallery ${id}`;

            let coverUrl = imgEl?.getAttribute('data-src') || imgEl?.src || '';
            if (coverUrl.startsWith('//')) {
                coverUrl = 'https:' + coverUrl;
            }

            if (coverUrl) {
                items.push({
                    id,
                    title: title.replace(/\s+/g, ' ').trim(),
                    coverUrl,
                    url: `${BASE_URL}/g/${id}/`,
                });
            }
        } catch (e) {
            console.error('Error parsing gallery item:', e);
        }
    }

    return items;
}


function hasNextPage(doc) {
    const pagination = doc.querySelector('.pagination');
    if (!pagination) return false;

    const nextLink = pagination.querySelector('a.next');
    return !!nextLink;
}


module.exports = {

    normalizeTachiURL(rawId, title) {
        const match = rawId.match(/(\d{5,7})/);
        if (match) {
            return match[1];
        }
        return rawId;
    },

    getTachiyomiSourceNames() {
        return [
            'nhentai',
            'NHentai',
            'nHentai'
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
                id: 'sort',
                label: 'Sort By',
                type: 'select',
                options: [
                    { value: '', label: 'Recent' },
                    { value: 'popular-today', label: 'Popular Today' },
                    { value: 'popular-week', label: 'Popular This Week' },
                    { value: 'popular', label: 'Popular All Time' },
                ],
                default: ''
            },
        ];
    },


    async getPopularManga(page, filters = {}) {
        try {
            const sort = filters.sort || 'popular';
            let url = `${BASE_URL}/search/?q=english&page=${page}`;
            if (sort) {
                url += `&sort=${sort}`;
            }
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            return {
                manga: parseGalleryList(doc),
                hasNextPage: hasNextPage(doc),
            };
        } catch (e) {
            console.error('getPopularManga failed:', e);
            throw e;
        }
    },


    async getLatestManga(page, filters = {}) {
        try {
            const sort = filters.sort || '';
            let url = `${BASE_URL}/search/?q=english&page=${page}`;
            if (sort) {
                url += `&sort=${sort}`;
            }
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            return {
                manga: parseGalleryList(doc),
                hasNextPage: hasNextPage(doc),
            };
        } catch (e) {
            console.error('getLatestManga failed:', e);
            throw e;
        }
    },


    async searchManga(query, page, filters = {}) {
        const searchQuery = encodeURIComponent(query);
        const sort = filters.sort || '';
        let url = `${BASE_URL}/search/?q=${searchQuery}&page=${page}`;
        if (sort) {
            url += `&sort=${sort}`;
        }
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseGalleryList(doc),
            hasNextPage: hasNextPage(doc),
        };
    },


    async getMangaDetails(mangaId) {
        const url = `${BASE_URL}/g/${mangaId}/`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        const titleEl = doc.querySelector('h1.title .pretty');
        const title = titleEl?.textContent?.trim() || `Gallery ${mangaId}`;

        const coverImg = doc.querySelector('#cover img');
        let coverUrl = coverImg?.getAttribute('data-src') || coverImg?.src || '';
        if (coverUrl.startsWith('//')) {
            coverUrl = 'https:' + coverUrl;
        }

        let artist = '';
        let group = '';
        const genres = [];
        let parody = '';
        let language = 'english';
        let pageCount = 0;
        let category = '';

        const tagContainers = doc.querySelectorAll('#tags .tag-container');
        for (const container of tagContainers) {
            const fieldText = container.textContent?.toLowerCase() || '';
            const tagEls = container.querySelectorAll('.tag .name');
            const tags = Array.from(tagEls).map(el => el.textContent?.trim()).filter(Boolean);

            if (fieldText.includes('parodies:')) {
                parody = tags.join(', ');
            } else if (fieldText.includes('tags:')) {
                genres.push(...tags);
            } else if (fieldText.includes('artists:')) {
                artist = tags.join(', ');
            } else if (fieldText.includes('groups:')) {
                group = tags.join(', ');
            } else if (fieldText.includes('languages:')) {
                const lang = tags.find(t => t !== 'translated');
                if (lang) language = lang;
            } else if (fieldText.includes('categories:')) {
                category = tags.join(', ');
            } else if (fieldText.includes('pages:')) {
                const pageTag = container.querySelector('.tag .name');
                if (pageTag) {
                    pageCount = parseInt(pageTag.textContent?.trim() || '0', 10);
                }
            }
        }

        const description = parody ? `Parody: ${parody}` : '';

        return {
            id: mangaId,
            title,
            coverUrl,
            author: artist || group || 'Unknown',
            artist: artist || 'Unknown',
            description,
            details: [
                { label: 'Pages', value: pageCount },
                { label: 'Language', value: language.charAt(0).toUpperCase() + language.slice(1) },
                { label: 'Category', value: category },
            ],
            status: 'completed',
            genres,
            url,
        };
    },


    async getChapterList(mangaId) {
        return [{
            id: mangaId,
            title: 'Full Gallery',
            chapterNumber: 1,
            url: `${BASE_URL}/g/${mangaId}/1/`,
        }];
    },


    async getChapterPages(chapterId) {
        const url = `${BASE_URL}/g/${chapterId}/`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        const pages = [];

        const thumbnails = doc.querySelectorAll('.thumb-container .gallerythumb img.lazyload');

        for (const thumb of thumbnails) {
            let thumbUrl = thumb.getAttribute('data-src') || thumb.src || '';

            if (thumbUrl.startsWith('data:')) {
                const noscript = thumb.closest('.thumb-container')?.querySelector('noscript');
                if (noscript) {
                    const match = noscript.innerHTML.match(/src="([^"]+)"/);
                    if (match) thumbUrl = match[1];
                }
            }

            if (thumbUrl.startsWith('//')) {
                thumbUrl = 'https:' + thumbUrl;
            }

            if (!thumbUrl || thumbUrl.startsWith('data:')) continue;

            // Fix doubled extensions like .webp.webp -> .webp 
            // (what if triple? edge case)
            let fullUrl = thumbUrl.replace(/\.(jpg|png|gif|webp)\.\1$/i, '.$1');
            console.log(fullUrl);
            // Convert thumbnail URL to full image URL
            fullUrl = fullUrl
                .replace(/\/\/t(\d+)\.nhentai\.net/, '//i$1.nhentai.net')
                .replace(/(\d+)t\.(jpg|png|gif|webp)(?:\.(jpg|png|gif|webp))*$/i, '$1.$2');
            console.log(fullUrl);
            pages.push(fullUrl);
        }

        return pages;
    },
};
