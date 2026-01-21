# Mangyomi Extension Development Guide

A comprehensive guide for creating extensions for the Mangyomi manga reader.

## Overview

Extensions are JavaScript modules that run in a **sandboxed browser environment**. They allow Mangyomi to fetch manga data from various websites. Each extension is isolated for security but has access to special APIs for web scraping and handling anti-bot measures.

## Extension Structure

```
my-extension/
├── manifest.json    # Extension metadata (required)
├── index.js         # Extension code (required)
└── icon.png         # Extension icon (optional)
```

---

## manifest.json

```json
{
    "id": "myextension",
    "name": "My Extension",
    "version": "1.0.0",
    "baseUrl": "https://example.com",
    "icon": {
        "png": "icon.png"
    },
    "permissions": {
        "domains": ["example.com", "*.example.com", "cdn.example.net"]
    },
    "language": "en",
    "nsfw": false
}
```

### Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | string | ✅ | Unique identifier (lowercase, no spaces) |
| `name` | string | ✅ | Display name |
| `version` | string | ✅ | Semantic version (e.g., "1.0.0") |
| `baseUrl` | string | ✅ | Primary website URL |
| `icon` | object/string | ❌ | Icon file reference |
| `permissions.domains` | string[] | ❌ | Additional allowed domains (wildcards supported) |
| `language` | string | ✅ | ISO 639-1 language code |
| `nsfw` | boolean | ✅ | Whether extension contains adult content |

---

## index.js - Required Methods

Your extension must export these methods via `module.exports`:

### `getImageHeaders()`

Returns HTTP headers required for loading images from this source.

```javascript
getImageHeaders() {
    return {
        'Referer': 'https://example.com/',
    };
}
```

**Returns:** `Record<string, string>`

---

### `getPopularManga(page, filters?)`

Fetches popular/trending manga.

```javascript
async getPopularManga(page, filters = {}) {
    const url = `https://example.com/popular?page=${page}`;
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);
    
    return {
        manga: parseMangaList(doc),
        hasNextPage: doc.querySelector('.next-page') !== null,
    };
}
```

**Parameters:**
- `page` (number): Page number (1-indexed)
- `filters` (object, optional): Active filter values

**Returns:** `{ manga: MangaListItem[], hasNextPage: boolean }`

---

### `getLatestManga(page, filters?)`

Fetches recently updated manga.

```javascript
async getLatestManga(page, filters = {}) {
    const url = `https://example.com/latest?page=${page}`;
    // ... similar to getPopularManga
}
```

---

### `searchManga(query, page, filters?)`

Searches for manga by title.

```javascript
async searchManga(query, page, filters = {}) {
    const searchQuery = encodeURIComponent(query);
    const url = `https://example.com/search?q=${searchQuery}&page=${page}`;
    // ... fetch and parse
}
```

**Parameters:**
- `query` (string): Search query
- `page` (number): Page number
- `filters` (object, optional): Active filter values

---

### `getMangaDetails(mangaId)`

Fetches detailed information about a manga.

```javascript
async getMangaDetails(mangaId) {
    const url = `https://example.com/manga/${mangaId}`;
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);

    return {
        id: mangaId,
        title: doc.querySelector('h1')?.textContent?.trim() || '',
        coverUrl: doc.querySelector('.cover img')?.src || '',
        author: doc.querySelector('.author')?.textContent?.trim() || 'Unknown',
        artist: doc.querySelector('.artist')?.textContent?.trim() || 'Unknown',
        description: doc.querySelector('.description')?.textContent?.trim() || '',
        status: 'ongoing', // 'ongoing' | 'completed' | 'hiatus' | 'unknown'
        genres: [...doc.querySelectorAll('.genre')].map(el => el.textContent.trim()),
        url: url,
    };
}
```

**Returns:** `MangaDetails`

---

### `getChapterList(mangaId)`

Fetches all chapters for a manga.

```javascript
async getChapterList(mangaId) {
    const url = `https://example.com/manga/${mangaId}`;
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);

    const chapters = [];
    const links = doc.querySelectorAll('.chapter-list a');

    for (const link of links) {
        const href = link.href;
        const match = href.match(/chapter-(\d+)/);
        
        chapters.push({
            id: `${mangaId}/chapter-${match[1]}`,
            title: link.textContent?.trim() || `Chapter ${match[1]}`,
            chapterNumber: parseFloat(match[1]),
            url: href,
            uploadDate: Date.parse(link.querySelector('.date')?.textContent) || undefined,
        });
    }

    // Sort newest first
    chapters.sort((a, b) => b.chapterNumber - a.chapterNumber);
    return chapters;
}
```

**Returns:** `Chapter[]`

---

### `getChapterPages(chapterId)`

Fetches all image URLs for a chapter.

```javascript
async getChapterPages(chapterId) {
    const url = `https://example.com/read/${chapterId}`;
    const html = await fetchPage(url);
    const doc = parseHTMLDoc(html);

    const pages = [];
    const images = doc.querySelectorAll('.reader-images img');

    for (const img of images) {
        let src = img.getAttribute('data-src') || img.src;
        if (src.startsWith('//')) src = 'https:' + src;
        pages.push(src);
    }

    return pages;
}
```

**Returns:** `string[]` (array of image URLs)

---

## index.js - Optional Methods

### `getFilters()`

Defines available filters for browsing/searching.

```javascript
getFilters() {
    return [
        {
            id: 'sort',
            label: 'Sort By',
            type: 'select',
            options: [
                { value: 'popular', label: 'Popular' },
                { value: 'latest', label: 'Latest' },
                { value: 'rating', label: 'Top Rated' },
            ],
            default: 'popular'
        },
        {
            id: 'status',
            label: 'Status',
            type: 'select',
            options: [
                { value: '', label: 'All' },
                { value: 'ongoing', label: 'Ongoing' },
                { value: 'completed', label: 'Completed' },
            ],
            default: ''
        },
        {
            id: 'genres',
            label: 'Genres',
            type: 'tri-state',
            options: [
                { value: 'action', label: 'Action' },
                { value: 'romance', label: 'Romance' },
                // ... more genres
            ],
            default: { include: [], exclude: [] }
        }
    ];
}
```

**Filter Types:**
- `select`: Single choice dropdown
- `tri-state`: Multi-choice with include/exclude states

---

### `getMangaCover(mangaId)`

**Performance optimization** - Returns cover URL without fetching full details page.

```javascript
async getMangaCover(mangaId) {
    // Construct URL directly if predictable
    return `https://cdn.example.com/covers/${mangaId}.jpg`;
}
```

**Returns:** `string | null`

---

### `normalizeTachiURL(rawId, title)` ⭐

**Tachiyomi Backup Support** - Normalizes manga URLs from Tachiyomi backups to match your extension's URL format.

```javascript
async normalizeTachiURL(rawId, title) {
    // For stable URL schemes (slug-based, numeric IDs)
    // Just clean up and return the ID
    return rawId.replace(/^\//, '').split('/')[0];
}
```

```javascript
// For dynamic URLs that change over time
async normalizeTachiURL(rawId, title) {
    // Search for the manga to get current URL
    try {
        const results = await window.__EXTENSION_EXPORTS__.searchManga(title, 1);
        if (results && results.manga && results.manga.length > 0) {
            return results.manga[0].id; // Use the current URL
        }
    } catch (e) {
        console.warn('Failed to normalize URL:', e);
    }
    return rawId; // Fallback to original
}
```

**When to implement:**
- **Required** if your extension sources are used in Tachiyomi
- Skip if URLs are very unstable or sources don't exist in Tachiyomi

**Important:** If you implement this method, the Tachiyomi importer will **skip** importing manga from your source if this method is NOT present. This prevents importing manga with incorrect URLs.

**Parameters:**
- `rawId` (string): Original manga ID/URL from Tachiyomi backup
- `title` (string): Manga title (for searching if needed)

**Returns:** `Promise<string>` - Normalized manga ID/URL

---

### `getChapterPagesStreaming(chapterId)` ⭐

**Progressive Page Loading** - Streams page URLs as they're discovered instead of waiting for all pages.

```javascript
async getChapterPagesStreaming(chapterId) {
    const allPages = [];
    const totalBatches = 5;
    
    for (let batch = 0; batch < totalBatches; batch++) {
        // Check if user left the reader (cancel background work)
        if (isStreamingCancelled()) {
            console.log('[MyExtension] Streaming cancelled by user');
            return allPages;
        }
        
        // Fetch this batch of pages
        const batchPages = await fetchBatch(chapterId, batch);
        allPages.push(...batchPages);
        
        // Send progress to UI - pages display immediately!
        sendStreamingPages(allPages, false); // false = not done yet
    }
    
    // Signal completion
    sendStreamingPages(allPages, true); // true = done
    return allPages;
}
```

**Benefits:**
- 📱 Pages appear in reader as they're discovered (faster perceived loading)
- 🛑 User can cancel and background work stops immediately
- 💾 Enables progressive caching during prefetch

**When to implement:**
- Sources with many pages that require multiple requests to discover
- Sources where page discovery is slow (viewer pages, pagination)

**Note:** Falls back to `getChapterPages()` if not implemented.

---

### `getTachiyomiSourceNames()`

**Tachiyomi Source Mapping** - Returns all Tachiyomi source names that should map to this extension.

```javascript
getTachiyomiSourceNames() {
    return [
        'My Source',
        'MySource',
        'my-source',
        'Alternative Name'
    ];
}
```

**Returns:** `string[]` - Array of source name variations

> **Tip:** Include common variations with different capitalization and spacing

---

## Sandbox APIs

These global functions are provided by the Mangyomi sandbox:

### `fetch(url, options?)`

Standard Fetch API, but **restricted to allowed domains** from your manifest.

```javascript
const response = await fetch('https://example.com/api/manga');
const data = await response.json();
```

> **Note:** Automatically includes credentials (cookies) for Cloudflare sessions.

---

### `parseHTML(html)`

Parses HTML string into a DOM Document using browser's DOMParser.

```javascript
const doc = parseHTML('<html><body><h1>Hello</h1></body></html>');
const title = doc.querySelector('h1').textContent; // "Hello"
```

---

### `browserFetch(url)` ⭐

**Cloudflare Bypass** - Opens a hidden browser window to fetch the page, executing JavaScript and handling Cloudflare challenges.

```javascript
async function fetchWithCloudflare(url) {
    // Try normal fetch first
    try {
        const response = await fetch(url);
        if (response.ok) return response.text();
    } catch (e) {}

    // Fall back to browser fetch
    console.log('Using browserFetch for:', url);
    const response = await browserFetch(url);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
    return response.text();
}
```

**When to use:**
- When you get 403/503/522 errors (Cloudflare protection)
- When JavaScript execution is required to render content
- When anti-bot measures block normal fetch

**Returns:** `{ ok: boolean, status: number, text(): Promise<string>, json(): Promise<any> }`

---

### `requestCloudflareSession(url)` ⭐

**Manual Cloudflare Solver** - Opens a visible window for the user to solve a Cloudflare captcha manually.

```javascript
async function handleCloudflare(url) {
    console.log('Requesting Cloudflare session...');
    const result = await requestCloudflareSession(url);
    
    if (result.success) {
        console.log('Cloudflare solved! Cookies:', result.cookies);
        // Retry the original request - cookies are now set
        return fetch(url);
    } else {
        throw new Error(`Cloudflare failed: ${result.message}`);
    }
}
```

**Returns:** `{ success: boolean, cookies?: string, message?: string }`

---

### `sendStreamingPages(pages, done)` ⭐

**Streaming API** - Sends page URLs progressively to the reader UI as they're discovered.

```javascript
// Send partial results (more pages coming)
sendStreamingPages(pages, false);

// Send final results (done loading)
sendStreamingPages(pages, true);
```

**Parameters:**
- `pages` (string[]): Array of all discovered page URLs so far
- `done` (boolean): `true` if all pages have been discovered

**Note:** Only works inside `getChapterPagesStreaming()`. Each call replaces the previous URLs in the reader.

---

### `isStreamingCancelled()` ⭐

**Cancellation Check** - Returns `true` if the user has left the reader (should stop background work).

```javascript
for (let batch = 0; batch < totalBatches; batch++) {
    if (isStreamingCancelled()) {
        console.log('[MyExtension] Cancelled - stopping early');
        return pages;
    }
    // ... fetch batch
}
```

**Returns:** `boolean` - `true` if streaming should stop

**When to check:**
- Before each network request in a loop
- Between expensive operations
- After any `await` that might take time

**Note:** Only available during `getChapterPagesStreaming()` execution.

## Complete Example: Handling Cloudflare

```javascript
const BASE_URL = 'https://example.com';

async function fetchPage(url, retries = 2, useBrowser = false) {
    // Use browserFetch if requested
    if (useBrowser && typeof browserFetch === 'function') {
        const response = await browserFetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
    }

    const response = await fetch(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 ...',
            'Referer': BASE_URL + '/',
        },
    });

    // Handle Cloudflare errors
    if (response.status === 403 || response.status === 503 || response.status === 522) {
        const body = await response.text();
        
        if (body.includes('Just a moment') || body.includes('cf-browser-verification')) {
            // Try browserFetch first (automatic)
            if (typeof browserFetch === 'function') {
                console.log('Cloudflare detected, using browserFetch...');
                return fetchPage(url, retries, true);
            }
            
            // Manual fallback
            if (typeof requestCloudflareSession === 'function') {
                const result = await requestCloudflareSession(url);
                if (result.success) {
                    return fetchPage(url, retries);
                }
            }
        }
        throw new Error(`HTTP ${response.status}: Blocked`);
    }

    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
}
```

---

## Data Types Reference

### MangaListItem

```typescript
interface MangaListItem {
    id: string;       // Unique identifier (used in URLs)
    title: string;    // Display title
    coverUrl: string; // Cover image URL
    url: string;      // Full URL to manga page
}
```

### MangaDetails

```typescript
interface MangaDetails {
    id: string;
    title: string;
    coverUrl: string;
    author: string;
    artist: string;
    description: string;
    status: 'ongoing' | 'completed' | 'hiatus' | 'unknown';
    genres: string[];
    url?: string;
}
```

### Chapter

```typescript
interface Chapter {
    id: string;           // Unique identifier
    title: string;        // Display title
    chapterNumber: number;// Numeric chapter (for sorting)
    volumeNumber?: number;// Optional volume number
    url: string;          // Full URL to chapter
    uploadDate?: number;  // Unix timestamp (optional)
}
```

### ExtensionFilter

```typescript
interface ExtensionFilter {
    id: string;
    label: string;
    type: 'select' | 'tri-state';
    options: { value: string; label: string }[];
    default?: string | { include: string[]; exclude: string[] };
}
```

---

## Best Practices

### 1. Rate Limiting
Always add delays between requests to avoid getting blocked:

```javascript
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

let lastRequestTime = 0;
const MIN_INTERVAL = 500; // 500ms between requests

async function fetchPage(url) {
    const now = Date.now();
    if (now - lastRequestTime < MIN_INTERVAL) {
        await delay(MIN_INTERVAL - (now - lastRequestTime));
    }
    lastRequestTime = Date.now();
    // ... fetch
}
```

### 2. Retry Logic
Add retry logic for transient errors:

```javascript
async function fetchPage(url, retries = 2) {
    try {
        const response = await fetch(url);
        if (response.status === 429) {
            if (retries > 0) {
                await delay(2000 + Math.random() * 1000);
                return fetchPage(url, retries - 1);
            }
        }
        return response;
    } catch (error) {
        if (retries > 0) {
            await delay(1000);
            return fetchPage(url, retries - 1);
        }
        throw error;
    }
}
```

### 3. Proper Headers
Set appropriate headers to mimic a real browser:

```javascript
fetch(url, {
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ...',
        'Accept': 'text/html,application/xhtml+xml,...',
        'Accept-Language': 'en-US,en;q=0.5',
        'Referer': BASE_URL + '/',
    }
});
```

### 4. Handle Missing Data Gracefully
Use optional chaining and fallbacks:

```javascript
const title = doc.querySelector('h1')?.textContent?.trim() || 'Unknown Title';
const author = doc.querySelector('.author')?.textContent?.trim() || 'Unknown';
```

### 5. Debug Logging
Use console.log for debugging (visible in app's debug dump):

```javascript
console.log('[MyExtension] Fetching:', url);
console.log('[MyExtension] Found', items.length, 'items');
```

---

## Testing Your Extension

1. Open **Settings → Extensions**
2. Enable **Developer Mode** 
3. Click **"Sideload Extension"** and select your extension folder
4. Go to **Browse** and select your extension from the source list
5. Test browsing, searching, and reading functionality

To get debug logs:
1. Open **Settings → About**
2. Click **"Generate Debug Dump"**
3. Check the log file on your desktop for extension errors

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| `Fetch blocked: domain not in allowed list` | Add domain to `permissions.domains` in manifest |
| HTTP 403/503/522 errors | Use `browserFetch()` for Cloudflare-protected sites |
| Images not loading | Check `getImageHeaders()` returns correct Referer |
| No results from search | Log the HTML and check selectors match the page structure |
| Duplicate chapters | Deduplicate by chapter number before returning |

---

## Example Extensions

Check the `mangyomi-ext` repository for working examples:
- **mangakakalot** - Complex routing, Cloudflare handling
- **weebcentral** - Filters, tri-state genres
- **nhentai** - NSFW content, image URL transformation
- **hentaiforce** - Simple structure, good starting point
