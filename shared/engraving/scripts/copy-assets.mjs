#!/usr/bin/env node
import { copyEngravingAssets } from "./assets.mjs";
copyEngravingAssets(process.argv[2] ?? process.cwd());
