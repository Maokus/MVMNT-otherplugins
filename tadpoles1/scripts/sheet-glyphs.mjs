import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../../shared/engraving/package.json", import.meta.url),
);
const opentype = require("opentype.js");
const root = new URL("../../shared/engraving/", import.meta.url);
const font = opentype.loadSync(new URL("vendor/Bravura.otf", root).pathname);
const metadata = JSON.parse(
  fs.readFileSync(new URL("vendor/bravura_metadata.json", root)),
);
const names = {
  cClef: 0xe05c,
  unpitchedPercussionClef1: 0xe069,
  brace: 0xe000,
  flag32ndUp: 0xe244,
  flag32ndDown: 0xe245,
  flag64thUp: 0xe246,
  flag64thDown: 0xe247,
  flag128thUp: 0xe248,
  flag128thDown: 0xe249,
  rest32nd: 0xe4e8,
  rest64th: 0xe4e9,
  rest128th: 0xe4ea,
};
const glyphs = {};
for (const [name, code] of Object.entries(names)) {
  const glyph = font.charToGlyph(String.fromCodePoint(code));
  if (!glyph.index) throw Error(`Missing ${name}`);
  const path = glyph.getPath(0, 0, 4); // One em is four staff spaces.
  const commands = path.commands.map((c) =>
    c.type === "M"
      ? { type: "moveTo", x: c.x, y: c.y }
      : c.type === "L"
        ? { type: "lineTo", x: c.x, y: c.y }
        : c.type === "C"
          ? {
              type: "bezierCurveTo",
              cp1x: c.x1,
              cp1y: c.y1,
              cp2x: c.x2,
              cp2y: c.y2,
              x: c.x,
              y: c.y,
            }
          : c.type === "Q"
            ? { type: "quadraticCurveTo", cpx: c.x1, cpy: c.y1, x: c.x, y: c.y }
            : { type: "closePath" },
  );
  const b = path.getBoundingBox();
  const anchors = Object.fromEntries(
    Object.entries(metadata.glyphsWithAnchors?.[name] ?? {}).map(([k, v]) => [
      k,
      { x: v[0], y: -v[1] },
    ]),
  );
  glyphs[name] = {
    commands,
    bounds: { x: b.x1, y: b.y1, width: b.x2 - b.x1, height: b.y2 - b.y1 },
    anchors,
    advance: (glyph.advanceWidth / font.unitsPerEm) * 4,
  };
}
fs.writeFileSync(
  new URL("../src/sheet-glyphs.json", import.meta.url),
  JSON.stringify(glyphs),
);
