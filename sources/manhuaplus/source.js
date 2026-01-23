/**
 * Manhua Plus Extension for Mangyomi
 * Uses Madara WordPress Theme
 */

const { createMadaraSource } = require('../../lib/themes/Madara/MadaraBase');

module.exports = createMadaraSource({
    baseUrl: 'https://manhuaplus.com',
    name: 'Manhua Plus',
    id: 'manhuaplus',

    // Don't use AJAX for manga list
    useLoadMoreRequest: false,

    // Rate limiting
    rateLimit: 500,

    tachiyomiNames: ['Manhua Plus', 'ManhuaPlus'],
});
