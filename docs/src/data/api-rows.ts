import type { ApiEntry } from "@f0rbit/ui/starlight/api-table";
import { sectionsBySubpath, type ExportCategory } from "./exports.ts";

// Apart from exports.ts, which the root typecheck reads before docs/ is installed.
export const categories = (subpath: string): ExportCategory[] => sectionsBySubpath.get(subpath)?.categories ?? [];

// A page has one table per subpath, so each row names its category.
export const rows = (subpath: string): ApiEntry[] =>
	categories(subpath).flatMap((category) => category.exports.map((entry) => ({ ...entry, description: `${entry.description} Category: ${category.name}.` })));

export const description = (subpath: string): string => sectionsBySubpath.get(subpath)?.description ?? "";
