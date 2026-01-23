/**
 * AllPornComic Extension for Mangyomi
 * Uses Madara WordPress Theme
 */

const { createMadaraSource } = require('../../lib/themes/Madara/MadaraBase');

module.exports = createMadaraSource({
    baseUrl: 'https://allporncomic.com',
    name: 'AllPornComic',
    id: 'allporncomic',

    // Custom path - uses "porncomic" instead of "manga"
    mangaSubString: 'porncomic',

    // Rate limiting
    rateLimit: 500,

    tachiyomiNames: ['AllPornComic'],
});
