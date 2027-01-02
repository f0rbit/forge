import { describe, expect, test } from "bun:test";
import { diff_exports, read_surfaces, type Surface } from "../tools/check-exports.ts";
import { sections, type SubpathSection } from "../docs/src/data/exports.ts";

const surface = (subpath: string, members: Record<string, readonly string[]>): Surface => ({
	subpath,
	names: Object.keys(members),
	has_member: (name, member) => members[name]?.includes(member) ?? false,
});

const section = (subpath: string, names: readonly string[]): SubpathSection => ({
	subpath,
	description: "",
	categories: [{ name: "all", exports: names.map((name) => ({ name, kind: "function", description: "" })) }],
});

const actual = [surface("pkg", { world: ["spawn"], presets: ["menu"] }), surface("pkg/grid", { grid: [] })];
const complete = [section("pkg", ["world", "world.spawn", "presets", "presets.menu"]), section("pkg/grid", ["grid"])];

describe("diff_exports", () => {
	test("accepts matching docs, including `name.member` entries", () => {
		expect(diff_exports(actual, complete)).toEqual([]);
	});

	test("reports a subpath with no section", () => {
		expect(diff_exports(actual, complete.slice(0, 1))).toEqual(["pkg/grid: subpath has no section"]);
	});

	test("reports an undocumented export", () => {
		const docs = [section("pkg", ["world", "presets.menu"]), ...complete.slice(1)];
		expect(diff_exports(actual, docs)).toEqual(["pkg: `presets` is exported but not documented"]);
	});

	test("reports a documented name, member or subpath that no longer exists", () => {
		const docs = [section("pkg", ["world", "presets", "presets.menu", "gone", "world.gone"]), ...complete.slice(1), section("pkg/old", [])];
		expect(diff_exports(actual, docs)).toEqual([
			"pkg: `gone` is documented but not exported",
			"pkg: `world.gone` is documented but not exported",
			"pkg/old: section has no matching subpath",
		]);
	});
});

// The reference tables key their rows by name.
test("names are unique within each subpath", () => {
	const repeated = sections.flatMap(({ subpath, categories }) => {
		const names = categories.flatMap((category) => category.exports.map((entry) => entry.name));
		return names.filter((name, index) => names.indexOf(name) !== index).map((name) => `${subpath}: ${name}`);
	});
	expect(repeated).toEqual([]);
});

test("docs/src/data/exports.ts matches the public exports", () => {
	expect(diff_exports(read_surfaces(), sections)).toEqual([]);
}, 60_000);
