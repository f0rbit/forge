import { plugin } from "bun";
import { forge_source } from "../forge-source.mjs";

// coin-collector depends on an old published forge; serve this repo's source to every importer instead.
plugin({
	name: "forge-source",
	setup: (build) => {
		forge_source.forEach(({ specifier, path }) => {
			build.module(specifier, async () => ({ exports: await import(path), loader: "object" }));
		});
	},
});
