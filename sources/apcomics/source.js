/**
 * AP Comics Extension for Mangyomi
 * Uses Madara WordPress Theme
 */

const { createMadaraSource } = require('../../lib/themes/Madara/MadaraBase');

module.exports = createMadaraSource({
    baseUrl: 'https://apcomics.org',
    name: 'AP Comics',
    id: 'apcomics',

    // Use new chapter endpoint
    useNewChapterEndpoint: true,

    // Rate limiting
    rateLimit: 500,

    tachiyomiNames: ['AP Comics', 'APComics'],
});
