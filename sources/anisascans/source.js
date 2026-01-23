/**
 * Anisa Scans Extension for Mangyomi
 * Uses Madara WordPress Theme
 */

const { createMadaraSource } = require('../../lib/themes/Madara/MadaraBase');

module.exports = createMadaraSource({
    baseUrl: 'https://anisascans.in',
    name: 'Anisa Scans',
    id: 'anisascans',

    // Don't use AJAX for manga list
    useLoadMoreRequest: false,

    // Use new chapter endpoint
    useNewChapterEndpoint: true,

    // Rate limiting
    rateLimit: 500,

    tachiyomiNames: ['Anisa Scans', 'AnisaScans'],
});
