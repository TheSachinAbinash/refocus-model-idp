const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const output = path.resolve('apps/mobile/assets');
fs.mkdirSync(output, { recursive: true });
const fontOutput = path.join(output, 'fonts');
fs.mkdirSync(fontOutput, { recursive: true });
for (const name of [
  'nunito-400.ttf',
  'nunito-700.ttf',
  'noto-sans-tamil-400.ttf',
  'noto-sans-tamil-600.ttf',
  'manrope-500.ttf',
  'manrope-700.ttf',
  'nunito-OFL.txt',
  'notosanstamil-OFL.txt',
  'manrope-OFL.txt',
])
  fs.copyFileSync(path.join('apps/web/public/fonts', name), path.join(fontOutput, name));
fs.copyFileSync(
  'design/login/mobile-lakeside-v1.webp',
  path.join(output, 'mobile-lakeside-v1.webp'),
);
const symbol = fs
  .readFileSync('design/branding/reframe-app-symbol.svg', 'utf8')
  .replace(/<svg[^>]*>|<\/svg>/g, '')
  .replace(/<title[^>]*>.*?<\/title>/gs, '');
async function render(filename, size, padding, background) {
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${128 + padding * 2} ${128 + padding * 2}">${background ? `<rect width="100%" height="100%" fill="${background}"/>` : ''}<g fill="none" transform="translate(${padding} ${padding})">${symbol}</g></svg>`;
  await sharp(Buffer.from(source)).resize(size, size).png().toFile(path.join(output, filename));
}
(async () => {
  await render('icon.png', 1024, 32, '#f8f7ef');
  // Adaptive launchers crop the foreground's outer third. Reserve enough
  // padding to keep the approved symbol spacing inside the visible mask.
  await render('adaptive-foreground.png', 1024, 80, null);
  console.log('Exported the approved softer Reframe Android icons.');
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
