/**
 * NeloManga source - MangaBox variant
 */
const { createMangaBoxSource } = require('../../lib/themes/MangaBox/MangaBoxBase');

module.exports = createMangaBoxSource({
    baseUrl: 'https://www.nelomanga.net',
    name: 'NeloManga',
    id: 'nelomanga',
    tachiyomiNames: ['NeloManga', 'Nelomanga.net'],
    hasChapterApi: true,
    coverServer: 'https://img-r1.2xstorage.com/thumb',
});
