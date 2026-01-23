/**
 * @fileoverview Madara Theme Factory
 * Creates a complete source implementation from a simple config.
 * Madara is a popular WordPress theme used by many manga sites.
 * 
 * Usage:
 *   const config = { baseUrl: 'https://manhuaus.org', name: 'ManhuaUS', ... };
 *   module.exports = createMadaraSource(config);
 */

const { delay, parseHTMLDoc, fixUrl, createRateLimiter } = require('../../core/BaseSource');

// ============================================================
// Default Configuration
// ============================================================

const DEFAULT_CONFIG = {
    // Required - must be overridden
    baseUrl: '',
    name: 'Madara',
    id: 'madara',

    // Rate limiting
    rateLimit: 300,

    // Path configurations
    mangaSubString: 'manga',

    // Date format pattern (for parsing dates)
    dateFormat: 'MMMM dd, yyyy',

    // Whether to use new chapter AJAX endpoint
    useNewChapterEndpoint: true,

    // Custom AJAX action for chapter list (some sites use 'ajax_chap' instead of 'manga_get_chapters')
    chapterAjaxAction: 'manga_get_chapters',

    // Form parameter name for manga ID (some sites use 'post_id' instead of 'manga')
    chapterFormParam: 'manga',

    // Custom headers for sites with anti-bot protection (merged with defaults)
    customHeaders: {},

    // Tachiyomi source names this extension maps to
    tachiyomiNames: [],
};

// ============================================================
// Default Selectors
// ============================================================

const DEFAULT_SELECTORS = {
    // List pages
    mangaItem: 'div.page-item-detail, .manga__item',
    mangaLink: 'div.post-title a, .manga__item a',
    mangaCover: 'img',
    nextPage: 'div.nav-previous a, a.nextpostslink, nav.navigation-ajax',

    // Search
    searchItem: 'div.c-tabs-item__content, .manga__item',
    searchLink: 'div.post-title a',

    // Details page
    detailTitle: 'div.post-title h1, div.post-title h3, #manga-title h1',
    detailCover: 'div.summary_image img',
    detailDescription: 'div.description-summary div.summary__content, div.manga-excerpt',
    detailAuthor: 'div.author-content a, div.manga-authors a',
    detailArtist: 'div.artist-content a',
    detailStatus: 'div.summary-content',
    detailGenres: 'div.genres-content a',
    detailTags: 'div.tags-content a',
    // Note: altName and seriesType are found via custom logic, not selectors

    // Chapter list
    chaptersHolder: 'div[id^=manga-chapters-holder]',
    chapterItem: 'li.wp-manga-chapter',
    chapterLink: 'a',
    chapterDate: 'span.chapter-release-date, span.chapter-release-date i',

    // Reader
    pageBreak: 'div.page-break img, li.blocks-gallery-item img, .reading-content img',
};

// ============================================================
// Status Mappings
// ============================================================

const STATUS_COMPLETED = ['completed', 'completo', 'completado', 'concluído', 'finalizado', 'terminé', 'hoàn thành'];
const STATUS_ONGOING = ['ongoing', 'em lançamento', 'en cours', 'updating', 'ativo', 'devam ediyor', 'đang tiến hành'];
const STATUS_HIATUS = ['on hold', 'pausado', 'en espera', 'beklemede', 'đang chờ'];
const STATUS_CANCELLED = ['canceled', 'cancelled', 'cancelado', 'iptal edildi', 'đã hủy'];

// ============================================================
// Default Headers
// ============================================================

const DEFAULT_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.5',
};

// ============================================================
// Factory Function
// ============================================================

/**
 * Create a complete Madara source from config.
 * @param {Object} config - Source configuration
 * @returns {Object} - Complete source implementation
 */
function createMadaraSource(config) {
    const cfg = { ...DEFAULT_CONFIG, ...config };
    const selectors = { ...DEFAULT_SELECTORS, ...config.selectors };
    const rateLimiter = createRateLimiter(cfg.rateLimit);

    // ========== HTTP Client with Cloudflare Handling ==========
    async function fetchPage(url, retries = 2, useBrowser = false) {
        await rateLimiter.wait();

        // Use browserFetch for sites with Cloudflare protection
        if (useBrowser && typeof browserFetch === 'function') {
            console.log(`[${cfg.name}] Using browserFetch for:`, url);
            const response = await browserFetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status}: browserFetch failed`);
            return response.text();
        }

        try {
            const response = await fetch(url, {
                headers: {
                    ...DEFAULT_HEADERS,
                    'Referer': cfg.baseUrl + '/',
                    ...cfg.customHeaders,
                },
            });

            if (response.status === 429) {
                if (retries > 0) {
                    console.warn(`[${cfg.name}] Rate limited, waiting...`);
                    await delay(2000 + Math.random() * 1000);
                    return fetchPage(url, retries - 1);
                }
                throw new Error('HTTP 429: Rate Limit Exceeded');
            }

            // Handle Cloudflare challenges
            if (response.status === 522 || response.status === 403 || response.status === 401 || response.status === 503) {
                let body = '';
                try { body = await response.text(); } catch { }

                if (body.includes('cf-browser-verification') || body.includes('Just a moment') || response.status === 522) {
                    // Try browserFetch first (shares cookies)
                    if (typeof browserFetch === 'function') {
                        console.log(`[${cfg.name}] Cloudflare detected, using browserFetch...`);
                        return fetchPage(url, retries, true);
                    }
                    // Try requestCloudflareSession as fallback
                    if (typeof requestCloudflareSession === 'function') {
                        console.log(`[${cfg.name}] Requesting Cloudflare session...`);
                        const result = await requestCloudflareSession(url);
                        if (result.success) {
                            await delay(500);
                            return fetchPage(url, retries);
                        }
                    }
                }
                throw new Error(`HTTP ${response.status}: Cloudflare or server error`);
            }

            if (!response.ok) {
                throw new Error(`HTTP ${response.status} fetching ${url}`);
            }

            return response.text();
        } catch (error) {
            // If connection fails, try browserFetch
            if (retries > 0 && typeof browserFetch === 'function') {
                console.log(`[${cfg.name}] Connection error, trying browserFetch:`, error.message);
                return fetchPage(url, retries - 1, true);
            }
            if (retries > 0) {
                await delay(1000);
                return fetchPage(url, retries - 1);
            }
            throw error;
        }
    }

    async function postRequest(url, formData, retries = 2) {
        await rateLimiter.wait();

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    ...DEFAULT_HEADERS,
                    'Referer': cfg.baseUrl + '/',
                    'X-Requested-With': 'XMLHttpRequest',
                    'Content-Type': 'application/x-www-form-urlencoded',
                    ...cfg.customHeaders,
                },
                body: formData,
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            return response.text();
        } catch (error) {
            if (retries > 0) {
                await delay(1000);
                return postRequest(url, formData, retries - 1);
            }
            throw error;
        }
    }

    // ========== Parsing Helpers ==========
    function imageFromElement(element) {
        if (!element) return null;

        // Try multiple methods to get the actual image URL
        // Use direct property access first (like MangaBox theme), then getAttribute

        // Check data-src attribute (lazy loading) - both via property and getAttribute
        let src = element.dataset?.src || element.getAttribute('data-src');
        if (src && !src.includes('dflazy') && !src.includes('placeholder') && !src.includes('/themes/madara/images/')) {
            return src;
        }

        // Check data-lazy-src
        src = element.dataset?.lazySrc || element.getAttribute('data-lazy-src');
        if (src && !src.includes('dflazy') && !src.includes('placeholder') && !src.includes('/themes/madara/images/')) {
            return src;
        }

        // Check data-srcset or srcset - get the first URL (smaller, faster)
        const srcset = element.dataset?.srcset || element.getAttribute('data-srcset') || element.getAttribute('srcset');
        if (srcset) {
            const firstUrl = srcset.split(',')[0].trim().split(' ')[0];
            if (firstUrl && firstUrl.startsWith('http') && !firstUrl.includes('dflazy')) {
                return firstUrl;
            }
        }

        // Check data-cfsrc (Cloudflare)
        src = element.dataset?.cfsrc || element.getAttribute('data-cfsrc');
        if (src && !src.includes('dflazy') && !src.includes('placeholder') && !src.includes('/themes/madara/images/')) {
            return src;
        }

        // Finally try src - direct property or getAttribute
        src = element.src || element.getAttribute('src');
        if (src && !src.includes('dflazy') && !src.includes('placeholder') && !src.includes('/themes/madara/images/')) {
            return src;
        }

        return null;
    }

    function parseStatus(statusText) {
        if (!statusText) return 'unknown';
        const status = statusText.toLowerCase().trim();
        if (STATUS_COMPLETED.some(s => status.includes(s))) return 'completed';
        if (STATUS_ONGOING.some(s => status.includes(s))) return 'ongoing';
        if (STATUS_HIATUS.some(s => status.includes(s))) return 'hiatus';
        if (STATUS_CANCELLED.some(s => status.includes(s))) return 'cancelled';
        return 'unknown';
    }

    function parseRelativeDate(dateString) {
        const now = Date.now();
        const match = dateString.match(/(\d+)/);
        if (!match) return now;

        const num = parseInt(match[1], 10);
        const str = dateString.toLowerCase();

        if (str.includes('second')) return now - num * 1000;
        if (str.includes('minute') || str.includes('min')) return now - num * 60 * 1000;
        if (str.includes('hour')) return now - num * 60 * 60 * 1000;
        if (str.includes('day')) return now - num * 24 * 60 * 60 * 1000;
        if (str.includes('week')) return now - num * 7 * 24 * 60 * 60 * 1000;
        if (str.includes('month')) return now - num * 30 * 24 * 60 * 60 * 1000;
        if (str.includes('year')) return now - num * 365 * 24 * 60 * 60 * 1000;

        return now;
    }

    function parseChapterDate(dateText) {
        if (!dateText) return Date.now();
        dateText = dateText.trim();

        if (dateText.toLowerCase().includes('ago')) return parseRelativeDate(dateText);
        if (dateText.toLowerCase().includes('yesterday')) return Date.now() - 24 * 60 * 60 * 1000;
        if (dateText.toLowerCase().includes('today')) return Date.now();

        const parsed = Date.parse(dateText);
        return isNaN(parsed) ? Date.now() : parsed;
    }

    function extractSlug(url) {
        const match = url.match(new RegExp(`/${cfg.mangaSubString}/([^/]+)`));
        return match ? match[1].replace(/\/$/, '') : null;
    }

    function parseMangaList(doc, itemSelector, linkSelector) {
        const items = [];
        const mangaItems = doc.querySelectorAll(itemSelector);

        for (const item of mangaItems) {
            try {
                const titleLink = item.querySelector(linkSelector);
                if (!titleLink) continue;

                const title = titleLink.textContent.trim();
                const mangaUrl = titleLink.getAttribute('href');
                const slug = extractSlug(mangaUrl);
                if (!slug) continue;

                // Look for image - try .item-thumb img first, then fallback to any img
                let img = item.querySelector('.item-thumb img, .c-image-hover img');
                if (!img) {
                    img = item.querySelector('img');
                }
                const coverUrl = img ? imageFromElement(img) : null;

                items.push({
                    id: slug,
                    title,
                    coverUrl: fixUrl(coverUrl, cfg.baseUrl),
                });
            } catch { }
        }
        return items;
    }

    function hasNextPage(doc) {
        return !!doc.querySelector(selectors.nextPage);
    }

    // ========== Return Source Implementation ==========
    return {
        getTachiyomiSourceNames: () => cfg.tachiyomiNames.length ? cfg.tachiyomiNames : [cfg.name],

        getImageHeaders: () => ({
            'Referer': cfg.baseUrl + '/',
            'User-Agent': DEFAULT_HEADERS['User-Agent'],
        }),

        async getPopularManga(page) {
            const pageStr = page === 1 ? '' : `page/${page}/`;
            const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${pageStr}?m_orderby=views`;
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            return {
                manga: parseMangaList(doc, selectors.mangaItem, selectors.mangaLink),
                hasNextPage: hasNextPage(doc),
            };
        },

        async getLatestManga(page) {
            const pageStr = page === 1 ? '' : `page/${page}/`;
            const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${pageStr}?m_orderby=latest`;
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            return {
                manga: parseMangaList(doc, selectors.mangaItem, selectors.mangaLink),
                hasNextPage: hasNextPage(doc),
            };
        },

        async searchManga(query, page) {
            const pageStr = page === 1 ? '' : `page/${page}/`;
            const url = `${cfg.baseUrl}/${pageStr}?s=${encodeURIComponent(query)}&post_type=wp-manga`;
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            return {
                manga: parseMangaList(doc, selectors.searchItem, selectors.searchLink),
                hasNextPage: hasNextPage(doc),
            };
        },

        async getMangaDetails(mangaId) {
            const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${mangaId}/`;
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            // Title
            const titleEl = doc.querySelector(selectors.detailTitle);
            const title = titleEl ? titleEl.textContent.trim() : mangaId;

            // Thumbnail
            const thumbEl = doc.querySelector(selectors.detailCover);
            console.log(`[${cfg.name}] Cover selector: ${selectors.detailCover}`);
            console.log(`[${cfg.name}] Cover element found:`, !!thumbEl);
            if (thumbEl) {
                console.log(`[${cfg.name}] Cover element HTML:`, thumbEl.outerHTML?.substring(0, 200));
            }
            const rawThumb = thumbEl ? imageFromElement(thumbEl) : null;
            console.log(`[${cfg.name}] Raw thumbnail from imageFromElement:`, rawThumb);
            const thumbnail = rawThumb ? fixUrl(rawThumb, cfg.baseUrl) : null;
            console.log(`[${cfg.name}] Final thumbnail URL:`, thumbnail);

            // Description
            const descEl = doc.querySelector(selectors.detailDescription);
            let description = '';
            if (descEl) {
                const paragraphs = descEl.querySelectorAll('p');
                if (paragraphs.length > 0) {
                    description = Array.from(paragraphs).map(p => p.textContent.trim()).join('\n\n');
                } else {
                    description = descEl.textContent.trim();
                }
            }

            // Author
            const authorEl = doc.querySelector(selectors.detailAuthor);
            const author = authorEl ? authorEl.textContent.trim() : null;

            // Artist
            const artistEl = doc.querySelector(selectors.detailArtist);
            const artist = artistEl ? artistEl.textContent.trim() : null;

            // Status
            const statusEl = doc.querySelector(selectors.detailStatus);
            const status = statusEl ? parseStatus(statusEl.textContent) : 'unknown';

            // Genres
            const genreEls = doc.querySelectorAll(selectors.detailGenres);
            const genres = Array.from(genreEls).map(el => el.textContent.trim());

            // Alt titles - find using custom logic since :contains() is not valid CSS
            let altTitles = [];
            const postContentItems = doc.querySelectorAll('.post-content_item');
            for (const item of postContentItems) {
                const heading = item.querySelector('.summary-heading, h5');
                if (heading && heading.textContent.toLowerCase().includes('alt')) {
                    const content = item.querySelector('.summary-content');
                    if (content) {
                        altTitles = [content.textContent.trim()];
                        break;
                    }
                }
            }

            return {
                id: mangaId,
                title,
                coverUrl: thumbnail,
                description,
                author,
                artist,
                status,
                genres,
                altTitles,
                url,
            };
        },

        async getChapterList(mangaId) {
            const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${mangaId}/`;
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            // Check for AJAX chapter loading
            const chaptersHolder = doc.querySelector(selectors.chaptersHolder);
            let chapterElements = doc.querySelectorAll(selectors.chapterItem);

            // If no chapters found, try AJAX endpoint
            if (chapterElements.length === 0 && chaptersHolder) {
                const mangaIdAttr = chaptersHolder.getAttribute('data-id');

                // Try new AJAX endpoint first
                if (cfg.useNewChapterEndpoint) {
                    try {
                        const ajaxUrl = `${cfg.baseUrl}/${cfg.mangaSubString}/${mangaId}/ajax/chapters/`;
                        const ajaxHtml = await postRequest(ajaxUrl, '');
                        const ajaxDoc = parseHTMLDoc(ajaxHtml);
                        chapterElements = ajaxDoc.querySelectorAll(selectors.chapterItem);
                    } catch (e) {
                        console.warn(`[${cfg.name}] New chapter endpoint failed:`, e.message);
                    }
                }

                // Fall back to old admin-ajax.php endpoint
                if (chapterElements.length === 0 && mangaIdAttr) {
                    try {
                        const formData = `action=${cfg.chapterAjaxAction}&${cfg.chapterFormParam}=${mangaIdAttr}`;
                        const ajaxUrl = `${cfg.baseUrl}/wp-admin/admin-ajax.php`;
                        const ajaxHtml = await postRequest(ajaxUrl, formData);
                        const ajaxDoc = parseHTMLDoc(ajaxHtml);
                        chapterElements = ajaxDoc.querySelectorAll(selectors.chapterItem);
                    } catch (e) {
                        console.warn(`[${cfg.name}] Old chapter endpoint failed:`, e.message);
                    }
                }
            }

            const chapters = [];

            for (const element of chapterElements) {
                const linkEl = element.querySelector(selectors.chapterLink);
                if (!linkEl) continue;

                const chapterUrl = linkEl.getAttribute('href');
                const chapterName = linkEl.textContent.trim();

                // Extract chapter slug from URL
                const chapterMatch = chapterUrl.match(/\/([^\/]+)\/?$/);
                if (!chapterMatch) continue;
                const chapterSlug = chapterMatch[1];

                // Parse chapter number - try multiple patterns
                let chapterNumber = 0;

                // Pattern 1: "chapter X" or "ch. X" or "ch X"
                let numMatch = chapterName.match(/(?:chapter|ch\.?)[- ]?(\d+(?:\.\d+)?)/i);
                if (numMatch) {
                    chapterNumber = parseFloat(numMatch[1]);
                } else {
                    // Pattern 2: Try extracting number from URL slug (e.g., "chapter-218")
                    const slugNumMatch = chapterSlug.match(/(?:chapter|ch|ep|episode)[- ]?(\d+(?:\.\d+)?)/i);
                    if (slugNumMatch) {
                        chapterNumber = parseFloat(slugNumMatch[1]);
                    } else {
                        // Pattern 3: Just find any number in the name
                        const anyNumMatch = chapterName.match(/(\d+(?:\.\d+)?)/);
                        if (anyNumMatch) {
                            chapterNumber = parseFloat(anyNumMatch[1]);
                        }
                    }
                }

                // Parse date
                const dateEl = element.querySelector(selectors.chapterDate);
                const dateText = dateEl ? dateEl.textContent.trim() : null;
                const uploadDate = dateText ? parseChapterDate(dateText) : Date.now();

                chapters.push({
                    id: `${mangaId}/${chapterSlug}`,
                    name: chapterName,
                    chapterNumber,
                    uploadDate,
                });
            }

            // Sort chapters by number descending
            chapters.sort((a, b) => b.chapterNumber - a.chapterNumber);

            return chapters;
        },

        async getChapterPages(chapterId) {
            // chapterId format: "manga-slug/chapter-slug"
            const url = `${cfg.baseUrl}/${cfg.mangaSubString}/${chapterId}/?style=list`;
            const html = await fetchPage(url);
            const doc = parseHTMLDoc(html);

            const pages = [];
            const pageElements = doc.querySelectorAll(selectors.pageBreak);

            for (const img of pageElements) {
                const src = imageFromElement(img);
                if (src && !src.includes('logo') && !src.includes('icon') && !src.includes('avatar')) {
                    pages.push(src.trim());
                }
            }

            return pages;
        },
    };
}

module.exports = { createMadaraSource, DEFAULT_SELECTORS, DEFAULT_HEADERS };
