# Local engraving package

`@mvmnt-app/engraving` is the single source for the engraving system used by CommonNotation and
Tadpoles 1. It is a private local npm package; it is not published to a registry.

It owns musical models, MIDI normalization, spelling, rhythm, layout, vector glyphs, rendering,
effects, geometry, projection and schematic helpers. These are the same modules extracted from
CommonNotation 1.3.0. Plugin element definitions, presets and demo content stay in their plugins.

## Install and use

Install this package's development tools once, then install each consumer:

```sh
cd shared/engraving
npm install
npm run typecheck
npm test
cd ../../commonnotation
npm install
npm run check
npm run build
cd ../tadpoles1
npm install
npm run check
npm run build
```

Consumers declare a local dependency:

```json
"@mvmnt-app/engraving": "file:../shared/engraving"
```

Import the public API or a focused module:

```ts
import { buildChord, NotationRenderer } from "@mvmnt-app/engraving";
import { spellPitch } from "@mvmnt-app/engraving/model";
```

The package exports TypeScript source for the plugins' browser bundler and TypeScript's Bundler
module resolution. Each normal plugin build compiles and embeds that source and its JSON glyph data;
there is no separate library build and no runtime package installation. This is not a Node.js runtime
package. The host-injected SDK is a peer dependency and stays external to plugin archives.
Changes to this directory are picked up on the next plugin build. Restart the plugin development
server after editing this linked package: its current watcher only monitors the plugin directory.

## Glyphs and licenses

The pinned Bravura font and metadata live under `vendor/`. To regenerate the vector subset:

```sh
npm run glyphs
```

The result is `src/glyph-data.json`. The plugins' `npm run glyphs` commands delegate here. Font
notices live in `assets/licenses/` and the generated subset keeps its **Commonnotation Glyphs** name.
The package supplies `mvmnt-engraving-assets [plugin-directory]`; consumers run it automatically
before `dev`, `check` and `build` to refresh the notices in their packaged `assets/licenses/`.
Node-only asset copying and font generation are kept separate from browser runtime exports.

## Verification

`npm run typecheck` checks the library and tests. `npm test` exercises the engraving utilities and
builds both consumer archives to verify that the library and glyph data are bundled, the SDK alone
remains external, and the font notices are present. Install both consumers before this archive test.
Each consumer also keeps its element, property and canvas-rendering tests.
