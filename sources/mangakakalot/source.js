/**
 * @fileoverview Mangakakalot source - using MangaBox factory
 * All logic is in the theme, this just provides config.
 */

const { createMangaBoxSource } = require('../../lib/themes/MangaBox/MangaBoxBase');

module.exports = createMangaBoxSource({
    baseUrl: 'https://www.mangakakalot.gg',
    name: 'Mangakakalot',
    id: 'mangakakalot',

    // Tachiyomi backup compatibility
    tachiyomiNames: [
        'Mangakakalot', 'Manganato', 'Manganelo', 'MangaNato',
        'Mangakakalot.com', 'ReadMangaNato', 'ReadManganato.com',
        'ChapMangaNato', 'Chapmanganato.to'
    ],

    // Has the /api/manga/{slug}/chapters endpoint
    hasChapterApi: true,

    // Cover image server
    coverServer: 'https://img-r1.2xstorage.com/thumb',
});
