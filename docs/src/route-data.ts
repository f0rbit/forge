import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { anchor, sections } from "./data/exports";

// reference.mdx renders its h2s from data, which Starlight's markdown heading collection can't see.
export const onRequest = defineRouteMiddleware((context) => {
	const { entry, toc } = context.locals.starlightRoute;
	if (entry.slug !== "reference" || !toc) return;
	toc.items.push(...sections.map((s) => ({ depth: 2, slug: anchor(s.subpath), text: s.subpath, children: [] })));
});
