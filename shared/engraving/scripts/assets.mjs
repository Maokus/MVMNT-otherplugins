import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

/** Keep the font license and provenance in each distributable plugin archive. */
export function copyEngravingAssets(pluginDirectory) {
  const source = fileURLToPath(new URL("../assets/licenses/", import.meta.url));
  const destination = path.join(
    path.resolve(pluginDirectory),
    "assets",
    "licenses",
  );
  mkdirSync(destination, { recursive: true });
  const files = readdirSync(source, { withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  );
  for (const file of files)
    copyFileSync(
      path.join(source, file.name),
      path.join(destination, file.name),
    );
  return files.map((file) => path.join(destination, file.name));
}
