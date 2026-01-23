/**
 * ManhuaUS Extension for Mangyomi
 * Uses Madara WordPress Theme
 * https://manhuaus.org
 */

const { createMadaraSource } = require('../../lib/themes/Madara/MadaraBase');

module.exports = createMadaraSource({
    baseUrl: 'https://manhuaus.org',
    name: 'ManhuaUS',
    id: 'manhuaus',

    // Rate limiting
    rateLimit: 300,

    // Path configuration
    mangaSubString: 'manga',

    // Use new chapter endpoint
    useNewChapterEndpoint: true,

    // Tachiyomi source names this extension maps to
    tachiyomiNames: ['ManhuaUS'],
});
