// Preview only: never writes the app's bundled icon assets.
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const output = path.resolve('design/branding/proposals');
const source = fs.readFileSync(path.join(output, 'reframe-soft-icon-v1.svg'));
async function main() {
  await sharp(source).resize(512, 512).png().toFile(path.join(output, 'reframe-soft-icon-v1.png'));
  const body = source.toString().match(/<rect width="192"[\s\S]*<\/g>/)[0];
  const icon = (x, y, size) =>
    `<g transform="translate(${x} ${y}) scale(${size / 192})">${body}</g>`;
  const canvas = `<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="640" viewBox="0 0 1120 640">
    <rect width="1120" height="640" fill="#edf1e8"/>
    <text x="64" y="74" font-family="Segoe UI, sans-serif" font-size="27" fill="#304d3d">A softer re:Focus</text>
    <text x="64" y="109" font-family="Segoe UI, sans-serif" font-size="17" fill="#697b68">Cream interiors · gentle green and sage · more breathing room</text>
    ${icon(80, 169, 344)}
    <text x="252" y="556" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="16" fill="#697b68">Icon detail</text>
    <rect x="533" y="169" width="515" height="344" rx="32" fill="#dce6d4"/>
    ${icon(637, 291, 64)}
    <text x="669" y="380" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="15" fill="#304d3d">re:Focus</text>
    <circle cx="905" cy="323" r="32" fill="#f8f7ef"/>
    <g transform="translate(873 291) scale(${64 / 192})"><g transform="translate(32 32)"><rect x="19" y="19" width="61" height="61" rx="23" stroke="#4c785f" stroke-width="7" fill="none"/><rect x="48" y="48" width="61" height="61" rx="23" stroke="#a3bd8b" stroke-width="7" fill="none"/></g></g>
    <text x="905" y="380" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="15" fill="#304d3d">re:Focus</text>
    <text x="790" y="556" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="16" fill="#697b68">At home-screen size · rounded and circular masks</text>
    <text x="64" y="610" font-family="Segoe UI, sans-serif" font-size="14" fill="#697b68">Preview for approval — not included in the Android bundle</text>
  </svg>`;
  await sharp(Buffer.from(canvas)).png().toFile(path.join(output, 'reframe-soft-icon-preview.png'));
  console.log('Rendered icon proposal; bundled assets unchanged.');
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
