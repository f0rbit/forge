#!/usr/bin/env bun
import { join } from "node:path";
import ts from "typescript";
import manifest from "../package.json";
import { sections, type SubpathSection } from "../docs/src/data/exports.ts";

export type Surface = {
	subpath: string;
	names: readonly string[];
	has_member: (name: string, member: string) => boolean;
};

const ROOT = new URL("..", import.meta.url).pathname;

const entries = Object.entries(manifest.exports).map(([key, target]) => ({
	subpath: `${manifest.name}${key.slice(1)}`,
	path: join(ROOT, target.import.replace("./dist/", "./src/").replace(/\.js$/, ".ts")),
}));

// `world.spawn` may name a property of the export itself, or of what calling it returns.
const memberLookup = (checker: ts.TypeChecker, exported: ReadonlyMap<string, ts.Symbol>) => (name: string, member: string): boolean => {
	const found = exported.get(name);
	if (!found) return false;
	const symbol = found.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(found) : found;
	const declaration = symbol.valueDeclaration;
	const type = declaration ? checker.getTypeOfSymbolAtLocation(symbol, declaration) : checker.getDeclaredTypeOfSymbol(symbol);
	const returned = type.getCallSignatures().map((signature) => signature.getReturnType());
	return [type, ...returned].some((candidate) => candidate.getProperty(member) !== undefined);
};

export const read_surfaces = (): Surface[] => {
	const program = ts.createProgram(
		entries.map((entry) => entry.path),
		{
			target: ts.ScriptTarget.ES2022,
			module: ts.ModuleKind.ESNext,
			moduleResolution: ts.ModuleResolutionKind.Bundler,
			allowImportingTsExtensions: true,
			resolveJsonModule: true,
			skipLibCheck: true,
			strict: true,
			noEmit: true,
			types: [],
		},
	);
	const checker = program.getTypeChecker();

	return entries.map(({ subpath, path }) => {
		const source = program.getSourceFile(path);
		const module = source && checker.getSymbolAtLocation(source);
		const symbols = module ? checker.getExportsOfModule(module) : [];
		const exported = new Map(symbols.map((symbol) => [symbol.getName(), symbol]));
		return { subpath, names: [...exported.keys()], has_member: memberLookup(checker, exported) };
	});
};

const documentedNames = (section: SubpathSection): string[] => section.categories.flatMap((category) => category.exports.map((entry) => entry.name));

const diffSection = (surface: Surface, names: readonly string[]): string[] => {
	const covered = new Set(names);
	const exists = (name: string): boolean => {
		const [root = "", member] = name.split(".");
		return member === undefined ? surface.names.includes(root) : surface.has_member(root, member);
	};

	return [
		...surface.names.filter((name) => !covered.has(name)).map((name) => `${surface.subpath}: \`${name}\` is exported but not documented`),
		...names.filter((name) => !exists(name)).map((name) => `${surface.subpath}: \`${name}\` is documented but not exported`),
	];
};

export const diff_exports = (surfaces: readonly Surface[], documented: readonly SubpathSection[]): string[] => {
	const by_subpath = new Map(documented.map((section) => [section.subpath, section]));
	const published = new Set(surfaces.map((surface) => surface.subpath));

	return [
		...surfaces.flatMap((surface) => {
			const section = by_subpath.get(surface.subpath);
			return section ? diffSection(surface, documentedNames(section)) : [`${surface.subpath}: subpath has no section`];
		}),
		...documented.filter((section) => !published.has(section.subpath)).map((section) => `${section.subpath}: section has no matching subpath`),
	];
};

if (import.meta.main) {
	const issues = diff_exports(read_surfaces(), sections);
	issues.forEach((issue) => console.error(issue));
	console.log(issues.length === 0 ? "exports.ts matches the public exports" : `${issues.length} export doc issues`);
	process.exit(issues.length === 0 ? 0 : 1);
}
