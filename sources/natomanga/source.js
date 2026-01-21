/**
 * NatoManga source - MangaBox variant
 */
const { createMangaBoxSource } = require('../../lib/themes/MangaBox/MangaBoxBase');

module.exports = createMangaBoxSource({
    baseUrl: 'https://www.natomanga.com',
    name: 'NatoManga',
    id: 'natomanga',
    tachiyomiNames: ['NatoManga', 'Natomanga.com'],
    hasChapterApi: true,
    coverServer: 'https://img-r1.2xstorage.com/thumb',
});
