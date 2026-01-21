/**
 * @fileoverview Bundle sources with esbuild.
 * Bundles theme + source into single index.js for each extension.
 */

const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const SOURCES_DIR = path.join(__dirname, '..', 'sources');
const DIST_DIR = path.join(__dirname, '..', 'dist');
const OLD_EXTENSIONS_DIR = path.join(__dirname, '..');

/**
 * Get list of sources to build.
 * @returns {string[]} Source directory names
 */
function getSources() {
    if (!fs.existsSync(SOURCES_DIR)) {
        console.log('No sources directory found');
        return [];
    }

    return fs.readdirSync(SOURCES_DIR).filter(name => {
        const sourcePath = path.join(SOURCES_DIR, name);
        return fs.statSync(sourcePath).isDirectory() &&
            fs.existsSync(path.join(sourcePath, 'source.js'));
    });
}

/**
 * Bundle a single source.
 * @param {string} sourceName - Source directory name
 */
async function bundleSource(sourceName) {
    const sourceDir = path.join(SOURCES_DIR, sourceName);
    const distDir = path.join(DIST_DIR, sourceName);

    // Ensure output directory exists
    if (!fs.existsSync(distDir)) {
        fs.mkdirSync(distDir, { recursive: true });
    }

    console.log(`Bundling ${sourceName}...`);

    try {
        await esbuild.build({
            entryPoints: [path.join(sourceDir, 'source.js')],
            bundle: true,
            format: 'cjs',
            platform: 'browser',
            target: 'es2020',
            outfile: path.join(distDir, 'index.js'),

            // Don't include node_modules - sandbox doesn't have them
            external: [],

            // Minify for smaller output (optional)
            minify: false,

            // Generate source maps for debugging
            sourcemap: 'inline',
        });

        // Copy manifest.json
        const manifestSrc = path.join(sourceDir, 'manifest.json');
        const manifestDest = path.join(distDir, 'manifest.json');
        if (fs.existsSync(manifestSrc)) {
            fs.copyFileSync(manifestSrc, manifestDest);
        }

        // Copy icon based on manifest.json specification
        const manifestSrcPath = path.join(sourceDir, 'manifest.json');
        if (fs.existsSync(manifestSrcPath)) {
            const manifest = JSON.parse(fs.readFileSync(manifestSrcPath, 'utf8'));
            const iconName = manifest.icon; // e.g., "icon.svg", "icon.png", "icon.webp"

            if (iconName) {
                const iconSrc = path.join(sourceDir, iconName);
                const oldIconSrc = path.join(OLD_EXTENSIONS_DIR, sourceName, iconName);
                const iconDest = path.join(distDir, iconName);

                if (fs.existsSync(iconSrc)) {
                    fs.copyFileSync(iconSrc, iconDest);
                } else if (fs.existsSync(oldIconSrc)) {
                    fs.copyFileSync(oldIconSrc, iconDest);
                } else {
                    console.warn(`  ⚠ ${sourceName}: icon "${iconName}" not found`);
                }
            }
        }

        const stats = fs.statSync(path.join(distDir, 'index.js'));
        console.log(`  ✓ ${sourceName} (${(stats.size / 1024).toFixed(1)} KB)`);

    } catch (error) {
        console.error(`  ✗ ${sourceName}: ${error.message}`);
        throw error;
    }
}

/**
 * Build all sources.
 */
async function buildAll() {
    console.log('=== Building Mangyomi Extensions ===\n');

    // Clean dist directory
    if (fs.existsSync(DIST_DIR)) {
        fs.rmSync(DIST_DIR, { recursive: true });
    }
    fs.mkdirSync(DIST_DIR, { recursive: true });

    const sources = getSources();

    if (sources.length === 0) {
        console.log('No sources found to build.');
        return;
    }

    console.log(`Found ${sources.length} source(s):\n`);

    let success = 0;
    let failed = 0;

    for (const source of sources) {
        try {
            await bundleSource(source);
            success++;
        } catch {
            failed++;
        }
    }

    console.log(`\n=== Build Complete ===`);
    console.log(`Success: ${success}, Failed: ${failed}`);

    if (failed > 0) {
        process.exit(1);
    }
}

/**
 * Watch mode for development.
 */
async function watch() {
    console.log('=== Watch Mode ===\n');

    const sources = getSources();

    for (const source of sources) {
        const sourceDir = path.join(SOURCES_DIR, source);
        const distDir = path.join(DIST_DIR, source);

        if (!fs.existsSync(distDir)) {
            fs.mkdirSync(distDir, { recursive: true });
        }

        const ctx = await esbuild.context({
            entryPoints: [path.join(sourceDir, 'source.js')],
            bundle: true,
            format: 'cjs',
            platform: 'browser',
            target: 'es2020',
            outfile: path.join(distDir, 'index.js'),
            sourcemap: 'inline',
        });

        await ctx.watch();
        console.log(`Watching ${source}...`);
    }

    console.log('\nPress Ctrl+C to stop.\n');
}

// CLI
const args = process.argv.slice(2);

if (args.includes('--watch') || args.includes('-w')) {
    watch().catch(console.error);
} else if (args.length > 0 && !args[0].startsWith('-')) {
    // Build specific source
    bundleSource(args[0]).catch(console.error);
} else {
    buildAll().catch(console.error);
}
