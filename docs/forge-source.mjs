import { fileURLToPath } from "node:url";
import forge from "../package.json" with { type: "json" };

// Maps every public specifier of @f0rbit/forge to the source file its built entry comes from.
export const forge_source = Object.entries(forge.exports).map(([key, target]) => ({
	specifier: `${forge.name}${key.slice(1)}`,
	path: fileURLToPath(new URL(target.import.replace("./dist/", "../src/").replace(/\.js$/, ".ts"), import.meta.url)),
}));
