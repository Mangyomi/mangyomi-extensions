/**
 * Coffee Manga Extension for Mangyomi
 * Uses Madara WordPress Theme
 */

const { createMadaraSource } = require('../../lib/themes/Madara/MadaraBase');

module.exports = createMadaraSource({
    baseUrl: 'https://coffeemanga.io',
    name: 'Coffee Manga',
    id: 'coffeemanga',

    // Don't use new chapter endpoint
    useNewChapterEndpoint: false,

    // Rate limiting
    rateLimit: 500,

    tachiyomiNames: ['Coffee Manga', 'CoffeeManga'],
});
