/**
 * @fileoverview Core utilities shared across all extensions.
 * These are truly common helpers - NOT the main extension logic.
 * Each extension implements its own methods, importing utilities as needed.
 */

// ============================================================
// Utility Functions (can be imported by extensions)
// ============================================================

/**
 * Delay execution for specified milliseconds.
 * @param {number} ms - Milliseconds to wait
 * @returns {Promise<void>}
 */
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Normalize diacritics in slugs (ä→a, ö→o, ü→u, etc.)
 * Fixes broken slugs where special characters are stripped instead of normalized.
 * @param {string} slug - Raw slug
 * @returns {string} - Normalized slug
 */
function normalizeSlug(slug) {
    return slug.normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') // Remove diacritical marks
        .replace(/[—–]/g, '-'); // Handle em-dash/en-dash
}

/**
 * Parse HTML string into a DOM document.
 * Uses sandbox-provided parseHTML or falls back to DOMParser.
 * @param {string} html - HTML string to parse
 * @returns {Document}
 */
function parseHTMLDoc(html) {
    const globalParseHTML = typeof parseHTML !== 'undefined' ? parseHTML : null;
    if (globalParseHTML) {
        return globalParseHTML(html);
    }
    // Fallback for non-sandboxed environments (development)
    const parser = new DOMParser();
    return parser.parseFromString(html, 'text/html');
}

/**
 * Fix protocol-relative or relative URLs.
 * @param {string} url - URL to fix
 * @param {string} baseUrl - Base URL for relative paths
 * @returns {string}
 */
function fixUrl(url, baseUrl) {
    if (!url) return '';
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return baseUrl + url;
    return url;
}

// ============================================================
// Ad Filtering Patterns
// ============================================================

/**
 * Common ad network URL patterns to filter out.
 */
const AD_URL_PATTERNS = [
    'doubleclick',
    'googlesyndication',
    'adservice',
    'amazon-adsystem',
    'ads.',
    'banner',
    'soulmate',
    'webnovel',
    'dating',
    'betting',
    'casino',
];

/**
 * Check if URL is likely an ad.
 * @param {string} url - URL to check
 * @returns {boolean}
 */
function isAdUrl(url) {
    const lower = url.toLowerCase();
    return AD_URL_PATTERNS.some(pattern => lower.includes(pattern));
}

/**
 * Common ad-related HTML content patterns.
 */
const AD_CONTENT_PATTERNS = [
    'advertisement',
    'sponsor',
    'promoted',
    'soulmate',
    'dating',
];

/**
 * Check if element is likely an ad based on content/class.
 * @param {Element} el - Element to check
 * @returns {boolean}
 */
function isAdElement(el) {
    const html = el.innerHTML?.toLowerCase() || '';
    const className = el.className?.toLowerCase() || '';

    if (className.includes('ad')) return true;
    return AD_CONTENT_PATTERNS.some(pattern => html.includes(pattern));
}

// ============================================================
// Rate Limiting
// ============================================================

/**
 * Create a rate limiter for a source.
 * @param {number} minInterval - Minimum milliseconds between requests
 * @returns {{wait: () => Promise<void>}}
 */
function createRateLimiter(minInterval = 600) {
    let lastRequestTime = 0;

    return {
        async wait() {
            const now = Date.now();
            const timeSinceLast = now - lastRequestTime;
            if (timeSinceLast < minInterval) {
                await delay(minInterval - timeSinceLast);
            }
            lastRequestTime = Date.now();
        }
    };
}

// ============================================================
// Exports
// ============================================================

module.exports = {
    // Utilities
    delay,
    normalizeSlug,
    parseHTMLDoc,
    fixUrl,

    // Ad filtering
    AD_URL_PATTERNS,
    AD_CONTENT_PATTERNS,
    isAdUrl,
    isAdElement,

    // Rate limiting
    createRateLimiter,
};
