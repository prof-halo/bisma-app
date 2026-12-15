// Renders the PWA icons and logo PNGs from the SVG sources in public/.
import sharp from "sharp";
import { readFileSync } from "node:fs";
const mark = readFileSync("public/logo-mark.svg");
const icon = readFileSync("public/icon.svg");
await sharp(icon, { density: 600 }).resize(192, 192).png().toFile("public/icon-192.png");
await sharp(icon, { density: 600 }).resize(512, 512).png().toFile("public/icon-512.png");
await sharp(icon, { density: 600 }).resize(180, 180).png().toFile("public/apple-touch-icon.png");
await sharp(mark, { density: 600 }).resize(256, 256).png().toFile("public/logo-mark.png");
if (process.argv[2]) await sharp(readFileSync(process.argv[2]), { density: 300 }).png().toFile(process.argv[3]);
console.log("icons written");
