import { afterEach, expect, it } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPluginArchive } from "@mvmnt-app/plugin-tools";
import { unzipSync } from "fflate";
import { copyEngravingAssets } from "../scripts/assets.mjs";

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

it("copies the canonical font notices to a consumer without overwriting other assets", () => {
  const consumer = mkdtempSync(path.join(tmpdir(), "mvmnt-engraving-assets-"));
  temporary.push(consumer);
  const unrelated = path.join(consumer, "assets", "licenses", "Other.txt");
  mkdirSync(path.dirname(unrelated), { recursive: true });
  writeFileSync(unrelated, "Other asset license");
  const copied = copyEngravingAssets(consumer);
  expect(copied.map((file) => path.basename(file)).sort()).toEqual([
    "Bravura-OFL.txt",
    "PROVENANCE.txt",
  ]);
  for (const file of copied)
    expect(readFileSync(file, "utf8")).toBe(
      readFileSync(
        new URL(`../assets/licenses/${path.basename(file)}`, import.meta.url),
        "utf8",
      ),
    );
  // Repeated builds refresh notices rather than accumulating copies.
  expect(copyEngravingAssets(consumer)).toEqual(copied);
  expect(readFileSync(unrelated, "utf8")).toBe("Other asset license");
});

it.each(["commonnotation", "tadpoles1"])(
  "bundles the shared engraving library and notices into %s",
  async (name) => {
    const directory = fileURLToPath(
      new URL(`../../../${name}/`, import.meta.url),
    );
    copyEngravingAssets(directory);
    const result = await buildPluginArchive(directory, { minify: false });
    const files = unzipSync(result.bytes);
    expect(
      new TextDecoder().decode(files["assets/licenses/Bravura-OFL.txt"]),
    ).toContain("SIL OPEN FONT LICENSE");
    expect(
      new TextDecoder().decode(files["assets/licenses/PROVENANCE.txt"]),
    ).toContain("37b194378b710cc40e406ab6c4b07608bb9548ae");
    for (const element of result.bundledManifest.elements) {
      const code = new TextDecoder().decode(files[element.entry]);
      const dependencies = [
        ...code.matchAll(/require\(["']([^"']+)["']\)/g),
      ].map((match) => match[1]);
      expect(dependencies.length).toBeGreaterThan(0);
      expect(
        dependencies.every(
          (specifier) =>
            specifier === "@mvmnt-app/plugin-sdk" ||
            specifier.startsWith("@mvmnt-app/plugin-sdk/"),
        ),
      ).toBe(true);
      expect(code).not.toContain('require("@mvmnt-app/engraving');
      expect(code).toContain("bezierCurveTo");
    }
    expect(
      Object.keys(files).some(
        (file) => file.includes("vendor/") || file.includes("node_modules/"),
      ),
    ).toBe(false);
  },
);
