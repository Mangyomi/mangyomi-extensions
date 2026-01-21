const BASE_URL = 'https://www.mangakakalot.gg';


// Normalize diacritics in slugs (ä→a, ö→o, ü→u, etc.)
// Fixes broken slugs where special characters are stripped instead of normalized
function normalizeSlug(slug) {
    return slug.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // Remove diacritical marks
        .replace(/[—–]/g, '-'); // Handle em-dash/en-dash
}


const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));


let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 600; // ms


async function fetchPage(url, retries = 2) {
    const now = Date.now();
    const timeSinceLast = now - lastRequestTime;
    if (timeSinceLast < MIN_REQUEST_INTERVAL) {
        await delay(MIN_REQUEST_INTERVAL - timeSinceLast);
    }
    lastRequestTime = Date.now();

    // Dynamic Referer based on the target URL
    let referer = BASE_URL + '/';
    try {
        const u = new URL(url);
        referer = u.origin + '/';
    } catch (e) { }

    try {
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Accept-Encoding': 'gzip, deflate, br',
                'Referer': referer,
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
            },
            credentials: 'include',
        });

        if (response.status === 429) {
            if (retries > 0) {
                console.warn(`Rate limited on ${url}, waiting 2s...`);
                await delay(2000 + Math.random() * 1000); // 2-3s delay
                return fetchPage(url, retries - 1);
            }
            throw new Error('HTTP 429: Too Many Requests (Rate Limit Exceeded)');
        }

        if (!response.ok) {
            // Handle 403/Cloudflare
            if (response.status === 403 || response.status === 401) {
                try {
                    const body = await response.text();
                    const preview = body.substring(0, 500);
                    console.error(`[Mangakakalot] 403 Response from ${url}:`);
                    console.error(`[Mangakakalot] Body preview: ${preview}`);

                    // Check if it's Cloudflare
                    if (body.includes('cf-browser-verification') || body.includes('Just a moment') || body.includes('Checking your browser')) {
                        console.log('[Mangakakalot] Cloudflare detected, requesting session...');

                        // Check if requestCloudflareSession is available
                        if (typeof requestCloudflareSession === 'function') {
                            const solveResult = await requestCloudflareSession(url);
                            if (solveResult.success) {
                                console.log('[Mangakakalot] Cloudflare solved, retrying request...');
                                // Retry the request - cookies should now be set
                                await delay(500);
                                return fetchPage(url, retries);
                            } else {
                                throw new Error(`Cloudflare challenge failed: ${solveResult.message || 'Unknown error'}`);
                            }
                        } else {
                            throw new Error(`HTTP 403: Cloudflare challenge detected for ${url}`);
                        }
                    }
                    if (body.includes('Access denied') || body.includes('blocked')) {
                        throw new Error(`HTTP 403: Access blocked for ${url}`);
                    }
                } catch (e) {
                    if (e.message && e.message.includes('Cloudflare')) {
                        throw e;
                    }
                    // If we can't read body, just throw generic error
                }
            }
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


// parseHTML is provided by the sandbox environment
function parseHTMLDoc(html) {
    // The sandbox provides parseHTML as a global
    const globalParseHTML = typeof parseHTML !== 'undefined' ? parseHTML : null;
    if (globalParseHTML) {
        return globalParseHTML(html);
    }
    // Fallback for non-sandboxed environments (development)
    const parser = new DOMParser();
    return parser.parseFromString(html, 'text/html');
}


function parseMangaList(doc) {
    const items = [];

    // Try different selectors for manga items (the site uses various layouts)
    const mangaItems = doc.querySelectorAll('.list-comic-item-wrap, .list-truyen-item-wrap, .story_item, .content-genres-item');

    // DEBUG: Log selector matches
    console.log('[Mangakakalot] parseMangaList found', mangaItems.length, 'items with combined selector');
    console.log('[Mangakakalot] .story_item count:', doc.querySelectorAll('.story_item').length);

    for (const item of mangaItems) {
        try {
            // Skip ads - check for common ad indicators in HTML content
            const itemHtml = item.innerHTML?.toLowerCase() || '';
            const itemClass = item.className?.toLowerCase() || '';
            if (
                itemClass.includes('ad') ||
                itemHtml.includes('advertisement') ||
                itemHtml.includes('sponsor') ||
                itemHtml.includes('promoted') ||
                itemHtml.includes('soulmate') ||
                itemHtml.includes('dating')
            ) {
                continue;
            }

            // Find the story item link (contains cover image)
            const storyItem = item.querySelector('.list-story-item');
            const linkEl = storyItem || item.querySelector('a[href*="/manga/"]');
            if (!linkEl) continue;

            // Find title - can be in h3 a or in the story item title attribute
            const titleEl = item.querySelector('h3 a');

            // Find cover image
            const imgEl = item.querySelector('img');

            const url = linkEl.href || linkEl.getAttribute('href') || '';
            const title = titleEl?.textContent?.trim() || linkEl.getAttribute('title') || linkEl.textContent?.trim() || imgEl?.alt || '';
            let coverUrl = imgEl?.src || imgEl?.getAttribute('data-src') || '';

            // Extract manga ID from URL (slug) - this is the CORRECT slug from the server
            const match = url.match(/\/manga\/([^\/\?]+)/);
            if (!match) continue;

            // Use the URL slug directly - it's the correct server-side slug
            // Don't generate from title as it can mismatch (e.g. apostrophe handling differs)
            const id = match[1];

            // Skip if title is empty or too short
            if (!title || title.length < 2) continue;

            // Skip external/ad URLs (must be mangakakalot link)
            if (url.includes('http') && !url.includes('mangakakalot')) continue;

            // Fix relative or protocol-relative URLs
            if (coverUrl.startsWith('//')) {
                coverUrl = 'https:' + coverUrl;
            } else if (coverUrl.startsWith('/')) {
                coverUrl = BASE_URL + coverUrl;
            }

            // Skip ad network images
            if (
                coverUrl.includes('doubleclick') ||
                coverUrl.includes('googlesyndication') ||
                coverUrl.includes('adservice') ||
                coverUrl.includes('amazon-adsystem') ||
                coverUrl.includes('ads.')
            ) {
                continue;
            }

            items.push({
                id,
                title: title.replace(/\s+/g, ' ').trim(),
                coverUrl,
                url: `${BASE_URL}/manga/${id}`,  // Use corrected slug-based URL
            });
        } catch (e) {
            console.error('Error parsing manga item:', e);
        }
    }

    return items;
}


function hasNextPage(doc) {
    // Look for pagination elements
    const lastPage = doc.querySelector('.page_last, a.page_blue.page_last');
    const nextPage = doc.querySelector('a.page_blue:not(.page_last)');

    return !!(lastPage || nextPage);
}

module.exports = {

    // Normalize Tachiyomi backup URLs to Mangakakalot format
    normalizeTachiURL(rawId, title) {
        // Strip domain/protocol if it's a full URL
        let cleanId = rawId;
        if (rawId.includes('://')) {
            try {
                const url = new URL(rawId);
                // Extract path after domain: /manga/slug or /manga-abc123
                cleanId = url.pathname.replace(/^\//, '').replace(/\/.*$/, '');
            } catch (e) {
                // Fallback: extract after last slash
                cleanId = rawId.split('/').filter(Boolean).pop() || rawId;
            }
        }

        // Remove 'manga/' prefix if present (e.g., "manga/slug" → "slug")
        if (cleanId.startsWith('manga/')) {
            cleanId = cleanId.replace('manga/', '');
        }

        const looksLikeOldId =
            cleanId.match(/^(manga|read)-[a-z0-9]+$/i) ||
            cleanId.match(/[a-z]{2,}\d{6,}/i);

        const isProperSlug = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(cleanId) && !cleanId.match(/\d{5,}/);
        const needsConversion = looksLikeOldId || !isProperSlug;

        if (needsConversion && title) {
            return title
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')  // Remove diacritical marks (ä→a)
                .toLowerCase()
                .replace(/['']/g, '-')
                .replace(/\.(\d)/g, '-$1')  // Period before number → hyphen (Lv.99 → Lv-99)
                .replace(/[^\w\s-]/g, '')
                .replace(/\s+/g, '-')
                .replace(/-+/g, '-')
                .replace(/^-|-$/g, '');
        }
        return cleanId; // Return cleaned ID (not original)
    },

    // Return all Tachiyomi source names that map to this extension
    getTachiyomiSourceNames() {
        return [
            'Mangakakalot',
            'Manganato',
            'Manganelo',
            'MangaNato',
            'Mangakakalot.com',
            'ReadMangaNato',
            'ReadManganato.com',
            'ChapMangaNato',
            'Chapmanganato.to'
        ];
    },

    getImageHeaders() {
        // Use the image server's expected referer - 2xstorage.com expects mangakakalot referer
        return {
            'Referer': 'https://www.mangakakalot.gg/',
            'Accept': 'image/webp,image/apng,image/*,*/*;q=0.8',
        };
    },

    getFilters() {
        return [
            {
                id: 'sort',
                label: 'Order By',
                type: 'select',
                options: [
                    { value: 'newest', label: 'Newest' },
                    { value: 'latest', label: 'Latest Updates' },
                    { value: 'topread', label: 'Top Read' },
                ],
                default: 'latest'
            },
            {
                id: 'status',
                label: 'Status',
                type: 'select',
                options: [
                    { value: 'all', label: 'All' },
                    { value: 'completed', label: 'Completed' },
                    { value: 'ongoing', label: 'Ongoing' },
                ],
                default: 'all'
            },
            {
                id: 'genre',
                label: 'Genre',
                type: 'select',
                options: [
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
                ],
                default: 'all'
            }
        ];
    },

    async getPopularManga(page, filters = {}) {
        try {
            // Build filter code from sort + status combination
            // Grid: newest=1-3, latest=4-6, topread=7-9 x all/completed/ongoing
            const filterGrid = {
                'newest-all': 1, 'newest-completed': 2, 'newest-ongoing': 3,
                'latest-all': 4, 'latest-completed': 5, 'latest-ongoing': 6,
                'topread-all': 7, 'topread-completed': 8, 'topread-ongoing': 9
            };

            const sort = filters.sort || 'topread';
            const status = filters.status || 'all';
            const genre = filters.genre || 'all';
            const filterCode = filterGrid[`${sort}-${status}`] || 7;

            const url = `${BASE_URL}/genre/${genre}?filter=${filterCode}&page=${page}`;
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            return {
                manga: parseMangaList(doc),
                hasNextPage: hasNextPage(doc),
            };
        } catch (e) {
            console.error('getPopularManga failed:', e);
            throw e;
        }
    },


    async getLatestManga(page, filters = {}) {
        const filterGrid = {
            'newest-all': 1, 'newest-completed': 2, 'newest-ongoing': 3,
            'latest-all': 4, 'latest-completed': 5, 'latest-ongoing': 6,
            'topread-all': 7, 'topread-completed': 8, 'topread-ongoing': 9
        };

        const sort = filters.sort || 'latest';
        const status = filters.status || 'all';
        const genre = filters.genre || 'all';
        const filterCode = filterGrid[`${sort}-${status}`] || 4;

        const url = `${BASE_URL}/genre/${genre}?filter=${filterCode}&page=${page}`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        return {
            manga: parseMangaList(doc),
            hasNextPage: hasNextPage(doc),
        };
    },


    async searchManga(query, page) {
        // Use HTML search page - URL slugs in href are correct
        const searchQuery = query.replace(/\s+/g, '_');
        const searchUrl = `${BASE_URL}/search/story/${searchQuery}?page=${page}`;

        try {
            console.log('[Mangakakalot] Searching:', searchUrl);
            const response = await browserFetch(searchUrl);

            if (!response.ok) {
                console.warn('[Mangakakalot] Search failed:', response.status);
                return { manga: [], hasNextPage: false };
            }

            const html = await response.text();
            const doc = parseHTMLDoc(html);
            const results = parseMangaList(doc);
            const hasMore = hasNextPage(doc);

            console.log('[Mangakakalot] Search returned', results.length, 'results');

            return {
                manga: results,
                hasNextPage: hasMore,
            };
        } catch (e) {
            console.error('[Mangakakalot] Search failed:', e);
            return { manga: [], hasNextPage: false };
        }
    },


    async getMangaDetails(mangaId) {
        let cleanId = mangaId;
        if (!mangaId.startsWith('http')) {
            if (cleanId.startsWith('/')) cleanId = cleanId.substring(1);
            if (cleanId.startsWith('manga/')) cleanId = cleanId.replace('manga/', '');
        }

        let url;
        // Smart Routing: Detect ID type
        if (mangaId.startsWith('http')) {
            url = mangaId;
            // Common redirect patterns
            if (url.includes('readmanganato.com') || url.includes('manganelo.com') || url.includes('manganato.com')) {
                url = url.replace(/https?:\/\/(readmanganato\.com|manganelo\.com|manganato\.com)/, 'https://chapmanganato.to');
            }
        } else if (cleanId.match(/^manga-[a-z0-9]+$/i)) {
            // It's a Manganato ID (e.g. manga-ng952689) -> Use ChapManganato
            url = `https://chapmanganato.to/${cleanId}`;
        } else {
            // Assume it's a Mangakakalot Slug
            url = `${BASE_URL}/manga/${cleanId}`;
        }

        console.log(`[Mangakakalot] Routing ID '${mangaId}' to '${url}'`);

        let html;
        try {
            html = await fetchPage(url);
        } catch (e) {
            // Network/Hard failure fallback
            if (url.includes('chapmanganato.to')) {
                const newUrl = url.replace('chapmanganato.to', 'natomanga.com');
                console.log(`[Mangakakalot] Fallback (on error) to ${newUrl}`);
                html = await fetchPage(newUrl);
                url = newUrl;
            } else {
                throw e;
            }
        }

        let doc = parseHTMLDoc(html);

        // Validation: Ensure we are on a Manga Details page
        let infoText = doc.querySelector('.manga-info-text, .story-info-right');

        // If validation fails AND it was a chapmanganato link (possible soft 404/redirect), try fallback
        if (!infoText && url.includes('chapmanganato.to')) {
            console.log('[Mangakakalot] Validation failed (soft 404), trying fallback to natomanga.com...');
            const newUrl = url.replace('chapmanganato.to', 'natomanga.com');
            try {
                html = await fetchPage(newUrl);
                doc = parseHTMLDoc(html);
                infoText = doc.querySelector('.manga-info-text, .story-info-right');
                if (infoText) {
                    url = newUrl;
                }
            } catch (err) {
                console.warn('[Mangakakalot] Fallback failed:', err);
            }
        }

        if (!infoText) {
            console.error('[Mangakakalot] Invalid manga page (missing info), possibly redirected:', url);
            throw new Error(`Invalid manga details page for ${url}`);
        }

        // Extract basic info FROM THE FOUND CONTAINER
        // This prevents picking up "Featured" items if we are on a weird page
        const title = infoText.querySelector('h1')?.textContent?.trim() || doc.querySelector('.story-info-right h1')?.textContent?.trim() || mangaId;

        // Try to find the image container associated with the info text
        // Usually .manga-info-pic is sibling or nearby. 
        // Logic: .manga-info-top -> .manga-info-pic (left), .manga-info-text (right)
        // OR .story-info-left (img), .story-info-right (text)

        // Try multiple selectors for cover image
        let coverImg = doc.querySelector('.manga-info-pic img, .story-info-left img, .info-image img, .manga-cover img, img[itemprop="image"]');

        // If still not found, search all images for a likely cover
        if (!coverImg) {
            const allImages = doc.querySelectorAll('img');
            for (const img of allImages) {
                const src = img.src || img.getAttribute('data-src') || '';
                if (!src) continue;
                // Skip small images, icons, ads
                if (src.includes('avatar') || src.includes('icon') || src.includes('logo') || src.includes('ad-')) continue;
                // Check if it might be a cover (usually has "cover" or "manga"/"comic" or "uploads" in URL)
                if (src.includes('cover') || src.includes('uploads') || src.includes('manga')) {
                    coverImg = img;
                    break;
                }
            }
        }

        let coverUrl = coverImg?.src || coverImg?.getAttribute('data-src') || '';

        console.log(`[Mangakakalot] Cover extraction - Raw: "${coverUrl}", CoverImg found: ${!!coverImg}`);

        if (coverUrl.startsWith('//')) {
            coverUrl = 'https:' + coverUrl;
        } else if (coverUrl.startsWith('/')) {
            try {
                const u = new URL(url);
                coverUrl = u.origin + coverUrl;
            } catch (e) {
                coverUrl = BASE_URL + coverUrl;
            }
        }

        console.log(`[Mangakakalot] Final coverUrl: "${coverUrl}"`);

        // Extract metadata from info list
        const infoItems = doc.querySelectorAll('.manga-info-text li, .variations-tableInfo tr, .story-info-right-extent p');
        let author = '';
        let artist = '';
        let status = 'unknown';
        const genres = [];

        for (const item of infoItems) {
            const text = item.textContent || '';

            if (text.toLowerCase().includes('author')) {
                const authorLinks = item.querySelectorAll('a');
                author = Array.from(authorLinks).map(a => a.textContent?.trim()).filter(Boolean).join(', ')
                    || text.replace(/Author\s*[:\-]?\s*/i, '').trim();
            }

            if (text.toLowerCase().includes('status')) {
                if (text.toLowerCase().includes('ongoing')) status = 'ongoing';
                else if (text.toLowerCase().includes('completed')) status = 'completed';
            }
        }

        // Extract genres from multiple possible locations
        let genreLinks = doc.querySelectorAll('.genres-wrap .genre-list a');

        // Manganato/Kakalot specific selectors
        if (genreLinks.length === 0) {
            // Usually found in a specific table row or list item
            const tableRows = doc.querySelectorAll('.variations-tableInfo tr');
            for (const row of tableRows) {
                if (row.textContent.includes('Genre')) {
                    genreLinks = row.querySelectorAll('a');
                    break;
                }
            }
        }

        if (genreLinks.length === 0) {
            // Fallback for older layouts, but be specific
            const genreRow = Array.from(doc.querySelectorAll('.manga-info-text li')).find(li => li.textContent.includes('Genre'));
            if (genreRow) {
                genreLinks = genreRow.querySelectorAll('a');
            }
        }

        // Blocklist for common non-genre UI elements that might accidentally be picked up
        const GENRE_BLOCKLIST = [
            'login', 'register', 'log in', 'sign up', 'rate', 'vote', 'upvote', 'downvote',
            'home', 'manga list', 'new release', 'latest updates', 'hot manga',
            'best', 'newest', 'oldest', 'weekly', 'monthly', 'all', // Sorting options
            'surprised', 'angry', 'sad', 'funny', 'love', // Emojis/Reactions
            'open toraka.com', 'learn more' // Ads
        ];

        for (const link of genreLinks) {
            const genre = link.textContent?.trim();
            if (!genre) continue;

            const lowerGenre = genre.toLowerCase();

            // Skip if it contains "Genre :" label itself
            if (lowerGenre.includes('genre :')) continue;

            // Skip if strict match in blocklist
            if (GENRE_BLOCKLIST.includes(lowerGenre)) continue;

            // Skip reactions/sorting often found in headers
            if (['login', 'rate', 'upvote', 'best', 'newest'].some(w => lowerGenre.startsWith(w))) continue;

            genres.push(genre);
        }

        // Extract description
        let textContent = '';

        try {
            const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
            for (const script of scripts) {
                const sanitizedJson = script.textContent.replace(/[\x00-\x1F\x7F]/g, (char) => {
                    const escapes = {
                        '\b': '\\b',
                        '\f': '\\f',
                        '\n': '\\n',
                        '\r': '\\r',
                        '\t': '\\t',
                    };
                    return escapes[char] || '';
                });
                const data = JSON.parse(sanitizedJson);
                if (data['@type'] === 'Book' && data.description) {
                    textContent = data.description;
                    break;
                }
                if (data.mainEntity && data.mainEntity['@type'] === 'Book' && data.mainEntity.description) {
                    textContent = data.mainEntity.description;
                    break;
                }
            }
        } catch (e) {
            console.error('Error parsing JSON-LD:', e);
        }

        if (!textContent) {
            const descEl = doc.querySelector('#panel-story-info-description, #noidungm, .panel-story-info-description, [itemprop="description"], .manga-info-description');
            if (descEl) {
                textContent = descEl.textContent;
            }
        }

        if (!textContent) {
            const headers = Array.from(doc.querySelectorAll('h2, h3, h4, strong, b'));
            const descHeader = headers.find(el => (el.textContent || '').trim().match(/^(Description|Summary)/i));
            if (descHeader) {
                let next = descHeader.nextElementSibling;
                if (next && next.tagName !== 'SCRIPT' && next.tagName !== 'STYLE') {
                    textContent = next.textContent;
                } else if (descHeader.parentElement) {
                    textContent = descHeader.parentElement.textContent;
                }
            }
        }

        if (!textContent) {
            textContent = doc.querySelector('meta[name="description"]')?.content ||
                doc.querySelector('meta[property="og:description"]')?.content || '';
        }

        let description = textContent?.trim() || '';

        description = description
            .replace(/^(Description|Summary)\s*[:\-]?\s*/i, '')
            .replace(/Read\s+more$/i, '')
            .trim();

        return {
            id: mangaId,
            title,
            coverUrl,
            author,
            description,
            status,
            genres,
            url,
        };
    },


    async getMangaCover(mangaId) {
        console.log('[Mangakakalot] getMangaCover called for:', mangaId);

        // Fast Path: Direct URL construction
        // Mangakakalot covers are predictable: https://img-r1.2xstorage.com/thumb/{slug}.webp
        // We need to extract the slug from the ID

        let slug = mangaId;
        if (slug.startsWith('http')) {
            // Extract from URL if it's a full URL
            const match = slug.match(/\/manga\/([^\/\?]+)/) || slug.match(/\/read-[a-z0-9]+/);
            if (match) {
                slug = match[1] || match[0].replace('/', '');
            } else {
                return null; // Can't predict
            }
        }

        // Normalize diacritics and special characters in slugs (ä→a, etc.)
        slug = normalizeSlug(slug);
        // https://img-r1.2xstorage.com/thumb/barbarians-adventure-in-a-fantasy-world.webp
        const coverUrl = `https://img-r1.2xstorage.com/thumb/${slug}.webp`;
        return coverUrl;
    },

    async getChapterList(mangaId) {
        console.log(`[Mangakakalot/Chapters] getChapterList called with mangaId: '${mangaId}'`);
        let cleanId = mangaId;
        if (!mangaId.startsWith('http')) {
            if (cleanId.startsWith('/')) cleanId = cleanId.substring(1);
            if (cleanId.startsWith('manga/')) cleanId = cleanId.replace('manga/', '');
        }
        console.log(`[Mangakakalot/Chapters] cleanId: '${cleanId}', isHTTP: ${mangaId.startsWith('http')}, isManganato: ${cleanId.match(/^manga-[a-z0-9]+$/i) ? 'yes' : 'no'}`);

        // For Mangakakalot slugs, use the new JSON API
        if (!mangaId.startsWith('http') && !cleanId.match(/^manga-[a-z0-9]+$/i)) {
            const apiUrl = `${BASE_URL}/api/manga/${cleanId}/chapters?limit=-1&offset=0`;
            console.log(`[Mangakakalot/Chapters] Using API for '${mangaId}': ${apiUrl}`);

            try {
                // Use serverFetch which uses Electron's net module for fast API calls
                console.log('[Mangakakalot/Chapters] Starting serverFetch for API...');
                const response = await serverFetch(apiUrl, {
                    'Accept': 'application/json',
                    'Referer': `${BASE_URL}/`,
                    'X-Requested-With': 'XMLHttpRequest',
                });
                console.log(`[Mangakakalot/Chapters] browserFetch response: ok=${response.ok}, status=${response.status}`);

                if (!response.ok) {
                    console.warn(`[Mangakakalot/Chapters] API returned ${response.status}`);
                    throw new Error(`API returned ${response.status}`);
                }

                const responseText = await response.text();
                console.log(`[Mangakakalot/Chapters] Response text length: ${responseText.length}, preview: ${responseText.substring(0, 200)}`);

                // Parse JSON - responseText might be raw JSON or wrapped in HTML
                let data;
                try {
                    data = JSON.parse(responseText);
                } catch (parseErr) {
                    // Try extracting JSON from HTML wrapper
                    console.log('[Mangakakalot/Chapters] Direct JSON parse failed, trying extraction...');
                    const jsonMatch = responseText.match(/\{[\s\S]*"chapters"[\s\S]*\}/);
                    if (jsonMatch) {
                        data = JSON.parse(jsonMatch[0]);
                    } else {
                        throw parseErr;
                    }
                }

                console.log(`[Mangakakalot/Chapters] Parsed data, keys: ${Object.keys(data)}`);

                // API returns { success: true, data: { chapters: [...] } }
                const chaptersData = data.data?.chapters || data.chapters;
                if (chaptersData && Array.isArray(chaptersData)) {
                    const chapters = chaptersData.map(ch => ({
                        id: `${cleanId}/${ch.chapter_slug}`,
                        title: ch.chapter_name || `Chapter ${ch.chapter_num}`,
                        chapterNumber: ch.chapter_num,
                        url: `${BASE_URL}/manga/${cleanId}/${ch.chapter_slug}`,
                        uploadDate: ch.updated_at ? Date.parse(ch.updated_at) : undefined,
                    }));

                    // API returns in descending order (latest first), which is what we want
                    console.log(`[Mangakakalot/Chapters] API returned ${chapters.length} chapters`);
                    return chapters;
                } else {
                    console.warn('[Mangakakalot/Chapters] Data missing chapters array:', data?.data ? Object.keys(data.data) : 'null');
                }
            } catch (e) {
                console.error('[Mangakakalot/Chapters] API fetch failed:', e.message, e.stack);
            }
        }

        // Fallback: HTML scraping for Manganato IDs or if API fails
        let url;
        if (mangaId.startsWith('http')) {
            url = mangaId;
            // Common redirect patterns
            if (url.includes('readmanganato.com') || url.includes('manganelo.com') || url.includes('manganato.com')) {
                url = url.replace(/https?:\/\/(readmanganato\.com|manganelo\.com|manganato\.com)/, 'https://chapmanganato.to');
            }
        } else if (cleanId.match(/^manga-[a-z0-9]+$/i)) {
            // It's a Manganato ID (e.g. manga-ng952689) -> Use ChapManganato
            url = `https://chapmanganato.to/${cleanId}`;
        } else {
            // Assume it's a Mangakakalot Slug (API failed, fallback)
            url = `${BASE_URL}/manga/${cleanId}`;
        }

        console.log(`[Mangakakalot/Chapters] HTML scraping for ID '${mangaId}' at '${url}'`);

        let html;
        try {
            html = await fetchPage(url);
        } catch (e) {
            if (url.includes('chapmanganato.to')) {
                const newUrl = url.replace('chapmanganato.to', 'natomanga.com');
                html = await fetchPage(newUrl);
                url = newUrl;
            } else {
                throw e;
            }
        }

        let doc = parseHTMLDoc(html);

        // Validation for chapter list page
        let chapterList = doc.querySelector('.chapter-list, .row-content-chapter');

        // Validation + Fallback for Soft 404s
        if (!chapterList && url.includes('chapmanganato.to')) {
            console.log('[Mangakakalot/Chapters] Validation failed (soft 404), trying fallback to natomanga.com...');
            const newUrl = url.replace('chapmanganato.to', 'natomanga.com');
            try {
                html = await fetchPage(newUrl);
                doc = parseHTMLDoc(html);
                chapterList = doc.querySelector('.chapter-list, .row-content-chapter');
                if (chapterList) {
                    url = newUrl;
                }
            } catch (err) {
                console.warn('[Mangakakalot/Chapters] Fallback failed:', err);
            }
        }

        if (!chapterList) {
            console.warn('[Mangakakalot] No chapter list found, possibly redirected or empty:', url);
            const infoText = doc.querySelector('.manga-info-text, .story-info-right');
            if (!infoText) {
                throw new Error(`Invalid manga page (redirected) for ${mangaId}`);
            }
        }

        const chapters = [];
        const chapterLinks = doc.querySelectorAll('.chapter-list a, .row-content-chapter a, a.chapter-name');

        for (const link of chapterLinks) {
            const href = link.href || link.getAttribute('href') || '';
            const text = link.textContent?.trim() || '';

            // Extract chapter number from URL or text
            const chapterMatch = href.match(/chapter[_-]?(\d+(?:[._-]\d+)?)/i)
                || text.match(/chapter\s*(\d+(?:\.\d+)?)/i);

            if (!chapterMatch) continue;

            const chapterNum = chapterMatch[1].replace(/[_-]/g, '.');
            const chapterNumber = parseFloat(chapterNum);
            const chapterId = `${mangaId}/chapter-${chapterMatch[1]}`;

            // Try to get upload date
            const parentRow = link.closest('.row, li, tr');
            const timeEl = parentRow?.querySelector('.chapter-time, span[title], .chapter-time-text');
            const timeText = timeEl?.textContent || timeEl?.getAttribute('title') || '';
            const uploadDate = timeText ? Date.parse(timeText) : undefined;

            chapters.push({
                id: chapterId,
                title: text || `Chapter ${chapterNumber}`,
                chapterNumber,
                url: href.startsWith('http') ? href : BASE_URL + href,
                uploadDate: isNaN(uploadDate) ? undefined : uploadDate,
            });
        }

        // Sort by chapter number descending (latest first) and remove duplicates
        const uniqueChapters = chapters.reduce((acc, ch) => {
            if (!acc.find(c => c.chapterNumber === ch.chapterNumber)) {
                acc.push(ch);
            }
            return acc;
        }, []);

        uniqueChapters.sort((a, b) => b.chapterNumber - a.chapterNumber);

        return uniqueChapters;
    },


    async getChapterPages(chapterId) {
        const url = `${BASE_URL}/manga/${chapterId}`;
        const html = await fetchPage(url);
        const doc = parseHTMLDoc(html);

        const pages = [];
        const container = doc.querySelector('.container-chapter-reader, .vung-doc, #vungdoc');

        if (!container) {
            console.error('Chapter reader container not found');
            // Try finding images in the whole document
            const allImages = doc.querySelectorAll('img[src*="storage"], img[data-src*="storage"]');
            for (const img of allImages) {
                const src = img.src || img.getAttribute('data-src') || '';
                if (src) {
                    pages.push(src.startsWith('//') ? 'https:' + src : src);
                }
            }
            return pages;
        }

        const images = container.querySelectorAll('img');

        for (const img of images) {
            // Check both src and data-src for lazy loaded images
            let src = img.src || img.getAttribute('data-src') || '';
            const alt = (img.getAttribute('alt') || '').toLowerCase();
            const title = (img.getAttribute('title') || '').toLowerCase();
            const srcLower = src.toLowerCase();

            // Ad filtering
            if (
                srcLower.includes('soulmate') ||
                srcLower.includes('webnovel') ||
                srcLower.includes('dating') ||
                srcLower.includes('betting') ||
                srcLower.includes('casino') ||
                srcLower.includes('banner') ||
                srcLower.includes('ad.') ||
                srcLower.includes('ads.') ||
                srcLower.includes('doubleclick') ||
                srcLower.includes('googlesyndication') ||
                srcLower.includes('adservice') ||
                srcLower.includes('amazon-adsystem') ||
                srcLower.includes('/images/bns/') ||
                alt.includes('soulmate') ||
                alt.includes('webnovel') ||
                title.includes('soulmate') ||
                title.includes('webnovel')
            ) {
                continue;
            }

            // Check parent/ancestors for ad classes
            const parent = img.closest('.ad, .banner, .advertisement, .ads, .facebook-share, .twitter-share, .banner-owner');
            if (parent) continue;

            if (src) {
                // Fix protocol-relative URLs
                if (src.startsWith('//')) {
                    src = 'https:' + src;
                }
                if (src.includes('http')) {
                    pages.push(src);
                }
            }
        }

        return pages;
    },
};
