/**
 * Mangabats source - MangaBox variant
 */
const { createMangaBoxSource } = require('../../lib/themes/MangaBox/MangaBoxBase');

module.exports = createMangaBoxSource({
    baseUrl: 'https://www.mangabats.com',
    name: 'Mangabats',
    id: 'mangabats',
    tachiyomiNames: ['Mangabats', 'MangaBats'],
    hasChapterApi: true,
    coverServer: 'https://img-r1.2xstorage.com/thumb',
});
