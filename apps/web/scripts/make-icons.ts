import { chromium } from '@playwright/test';
import path from 'node:path';

// Generates the PWA icons once: a plain "L" monogram on the theme colour, screenshot with
// Playwright's Chromium so no image dependency is needed. Run: pnpm exec tsx scripts/make-icons.ts
const BACKGROUND = '#171717';
const FOREGROUND = '#ffffff';

// glyph is the letter's height as a share of the canvas. Maskable icons keep it inside the
// central safe zone (a circle of 80% of the canvas), so launchers can crop freely.
const icons = [
  { file: 'icon-192.png', size: 192, glyph: 0.6 },
  { file: 'icon-512.png', size: 512, glyph: 0.6 },
  { file: 'icon-maskable-512.png', size: 512, glyph: 0.4 },
  { file: 'apple-touch-icon.png', size: 180, glyph: 0.6 },
];

async function main() {
  const outDir = path.resolve(process.cwd(), 'public/icons');
  const browser = await chromium.launch();
  for (const { file, size, glyph } of icons) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">` +
        `<rect width="100" height="100" fill="${BACKGROUND}"/>` +
        `<text x="50" y="50" fill="${FOREGROUND}" font-family="Arial, Helvetica, sans-serif" font-weight="700" ` +
        `font-size="${glyph * 100 * 1.4}" text-anchor="middle" dominant-baseline="central">L</text></svg></body>`,
    );
    await page.screenshot({ path: path.join(outDir, file) });
    await page.close();
  }
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
