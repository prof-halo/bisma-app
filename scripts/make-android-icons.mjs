// Renders the Android app's launcher icons and splash screens from public/icon.svg.
// Run after changing the logo: node scripts/make-android-icons.mjs
import sharp from "sharp";
import { readFileSync } from "node:fs";

const res = "android/app/src/main/res";
const svg = readFileSync("public/icon.svg", "utf8");
const square = Buffer.from(svg.replace('rx="112"', 'rx="0"'));
const rounded = Buffer.from(svg);
// Adaptive-icon foreground: transparent 108dp canvas with the logo inside the 66dp safe zone.
const art = svg.replace(/<rect[^>]*\/>/, "");
const fg = (px) => {
  const inner = Math.round(px * 0.6);
  return sharp(Buffer.from(art), { density: 600 }).resize(inner, inner).png().toBuffer()
    .then((b) => sharp({ create: { width: px, height: px, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: b, gravity: "center" }]).png());
};
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [d, px] of Object.entries(sizes)) {
  await sharp(rounded, { density: 600 }).resize(px, px).png().toFile(`${res}/mipmap-${d}/ic_launcher.png`);
  const circle = Buffer.from(`<svg width="${px}" height="${px}"><circle cx="${px / 2}" cy="${px / 2}" r="${px / 2}"/></svg>`);
  await sharp(square, { density: 600 }).resize(px, px).composite([{ input: circle, blend: "dest-in" }]).png().toFile(`${res}/mipmap-${d}/ic_launcher_round.png`);
  await (await fg(Math.round(px * 2.25))).toFile(`${res}/mipmap-${d}/ic_launcher_foreground.png`);
}
// Splash: cream background with the logo in the middle.
const splash = async (w, h, file) => {
  const s = Math.round(Math.min(w, h) * 0.4);
  const logo = await sharp(rounded, { density: 600 }).resize(s, s).png().toBuffer();
  await sharp({ create: { width: w, height: h, channels: 3, background: "#FBF6EF" } }).composite([{ input: logo, gravity: "center" }]).png().toFile(file);
};
const splashSizes = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
for (const [d, [w, h]] of Object.entries(splashSizes)) {
  await splash(w, h, `${res}/drawable-port-${d}/splash.png`);
  await splash(h, w, `${res}/drawable-land-${d}/splash.png`);
}
await splash(480, 320, `${res}/drawable/splash.png`);
console.log("android icons written");
