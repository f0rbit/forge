/**
 * Pulse analytics for the docs site (pageviews + client error capture).
 *
 * Static GitHub Pages deploy — no runtime env, so the pk_* ingest key is
 * hardcoded here. Ingest keys are write-only and safe to embed publicly.
 * No-ops cleanly when imported in a non-browser (build/SSR) context.
 */

import { createPulse } from "@f0rbit/pulse-client";

const PULSE_ENDPOINT = "https://pulse.devpad.tools";
const PULSE_PROJECT_ID = "project_7b9a052d-1a76-409c-a3ba-028718045b15";
const PULSE_INGEST_KEY = "pk_project7_15b55e1b745ea5fb665a82a4";

if (typeof window !== "undefined") {
	const pulse = createPulse({
		project_id: PULSE_PROJECT_ID,
		ingest_key: PULSE_INGEST_KEY,
		endpoint: PULSE_ENDPOINT,
		auto_pageview: true,
	});

	window.addEventListener("error", (e: ErrorEvent) => {
		pulse.captureError(e.error ?? new Error(e.message), {
			source: "window.onerror",
			filename: e.filename,
			lineno: e.lineno,
			colno: e.colno,
		});
	});
	window.addEventListener("unhandledrejection", (e: PromiseRejectionEvent) => {
		pulse.captureError(e.reason ?? new Error("unhandledrejection"), {
			source: "unhandledrejection",
		});
	});
}
