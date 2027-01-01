import { check_samples, type SampleFinding } from "@f0rbit/ui/starlight/check-samples";

const report = await check_samples({
	docs: "src/content/docs",
	paths: {
		"@f0rbit/forge": ["../src/index.ts"],
		// Before /light, which exports another `presets`.
		"@f0rbit/forge/presets": ["../src/presets/index.ts"],
		"@f0rbit/forge/light": ["../src/pixi/light/index.ts"],
		"@f0rbit/forge/*": ["../src/*/index.ts"],
	},
});

const describe = ({ file, line, message }: SampleFinding) => `${file}:${line} ${message}`;
const { samples, checked, skipped, unparsed, findings } = report;

unparsed.forEach((finding) => {
	console.warn(`unparsed ${describe(finding)}`);
});
findings.forEach((finding) => {
	console.error(describe(finding));
});
console.log(`${samples} samples: ${checked} checked, ${skipped} skipped, ${unparsed.length} unparsed, ${findings.length} findings`);

if (findings.length > 0) process.exit(1);
