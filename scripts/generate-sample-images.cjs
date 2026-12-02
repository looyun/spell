const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const INPUT_DIR = path.join(__dirname, '../src/assets/images/webp');
const OUTPUT_DIR = path.join(__dirname, '../public/images/samples');
const MANIFEST_FILE = path.join(__dirname, '../src/assets/data/sample-images.json');
const WIDTHS = [320, 640];

function isNewerOrEqual(candidate, referencePath) {
    return fs.existsSync(candidate) && fs.existsSync(referencePath) &&
        fs.statSync(candidate).mtimeMs >= fs.statSync(referencePath).mtimeMs;
}

async function generate() {
    const filenames = fs.readdirSync(INPUT_DIR)
        .filter(filename => /\.webp$/i.test(filename))
        .sort();
    const outputs = filenames.flatMap(filename => [
        path.join(OUTPUT_DIR, filename),
        ...WIDTHS.map(width => path.join(OUTPUT_DIR, `${path.basename(filename, '.webp')}-${width}.webp`))
    ]);

    if (fs.existsSync(MANIFEST_FILE) && outputs.every(output => {
        return isNewerOrEqual(output, __filename) &&
            isNewerOrEqual(output, path.join(INPUT_DIR, path.basename(output).replace(/-(320|640)(?=\.webp$)/, '')));
    })) {
        console.log(`Sample images are up to date (${filenames.length} images).`);
        return;
    }

    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const images = [];

    for (const filename of filenames) {
        const inputPath = path.join(INPUT_DIR, filename);
        const basename = path.basename(filename, '.webp');
        const originalOutput = path.join(OUTPUT_DIR, filename);
        fs.copyFileSync(inputPath, originalOutput);

        const metadata = await sharp(inputPath).metadata();
        const srcSet = [];

        for (const width of WIDTHS) {
            const outputName = `${basename}-${width}.webp`;
            await sharp(inputPath)
                .resize({ width, withoutEnlargement: true })
                .webp({ quality: 78, effort: 4 })
                .toFile(path.join(OUTPUT_DIR, outputName));
            srcSet.push(`images/samples/${outputName} ${width}w`);
        }

        images.push({
            filename,
            url: `images/samples/${filename}`,
            srcSet: srcSet.join(', '),
            sizes: '300px',
            width: metadata.width,
            height: metadata.height,
            aspectRatio: Number((metadata.width / metadata.height).toFixed(4))
        });
    }

    fs.mkdirSync(path.dirname(MANIFEST_FILE), { recursive: true });
    fs.writeFileSync(MANIFEST_FILE, `${JSON.stringify(images, null, 2)}\n`);
    console.log(`Generated ${images.length} sample images and ${MANIFEST_FILE}`);
}

generate().catch(error => {
    console.error(error);
    process.exit(1);
});
