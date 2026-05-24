import { ok, err, type Result } from "@f0rbit/corpus";
import type { Container, Renderer } from "pixi.js";

export type ScreenshotError =
	| { kind: "extract_failed"; cause: string }
	| { kind: "blob_failed"; cause: string };

export type ScreenshotOpts = {
	renderer: Renderer;
	target: Container;
};

const PNG_MIME = "image/png";
const EMPTY_BLOB = (): Blob => new Blob([], { type: PNG_MIME });

const has_to_blob = (c: unknown): c is { toBlob: (cb: (b: Blob | null) => void, type?: string) => void } =>
	typeof c === "object" && c !== null && typeof (c as { toBlob?: unknown }).toBlob === "function";

const has_extract_image = (r: unknown): r is { extract: { image: (target: Container) => Promise<HTMLImageElement> | HTMLImageElement } } =>
	typeof r === "object" && r !== null && typeof (r as { extract?: { image?: unknown } }).extract?.image === "function";

const has_extract_canvas = (r: unknown): r is { extract: { canvas: (target: Container) => unknown } } =>
	typeof r === "object" && r !== null && typeof (r as { extract?: { canvas?: unknown } }).extract?.canvas === "function";

const canvas_to_blob = async (canvas: unknown): Promise<Result<Blob, ScreenshotError>> => {
	if (!has_to_blob(canvas)) return err({ kind: "blob_failed", cause: "canvas missing toBlob" });
	return new Promise(resolve => {
		canvas.toBlob(b => {
			if (b) resolve(ok(b));
			else resolve(err({ kind: "blob_failed", cause: "toBlob returned null" }));
		}, PNG_MIME);
	});
};

const image_to_blob = async (img: HTMLImageElement): Promise<Result<Blob, ScreenshotError>> => {
	const src = img.src;
	if (!src || typeof src !== "string") return err({ kind: "blob_failed", cause: "image has no src" });
	if (src.startsWith("data:")) {
		const comma = src.indexOf(",");
		if (comma < 0) return err({ kind: "blob_failed", cause: "malformed data url" });
		const meta = src.slice(5, comma);
		const data = src.slice(comma + 1);
		const is_b64 = meta.includes(";base64");
		const mime = meta.split(";")[0] || PNG_MIME;
		try {
			if (is_b64) {
				const bin = (globalThis as { atob?: (s: string) => string }).atob?.(data) ?? "";
				const len = bin.length;
				const bytes = new Uint8Array(len);
				for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
				return ok(new Blob([bytes], { type: mime }));
			}
			return ok(new Blob([decodeURIComponent(data)], { type: mime }));
		} catch (e) {
			return err({ kind: "blob_failed", cause: (e as Error).message ?? String(e) });
		}
	}
	try {
		const fetch_fn = (globalThis as { fetch?: typeof fetch }).fetch;
		if (!fetch_fn) return err({ kind: "blob_failed", cause: "no fetch available" });
		const resp = await fetch_fn(src);
		const blob = await resp.blob();
		return ok(blob);
	} catch (e) {
		return err({ kind: "blob_failed", cause: (e as Error).message ?? String(e) });
	}
};

const try_extract_image = async (renderer: Renderer, target: Container): Promise<Result<Blob, ScreenshotError>> => {
	if (!has_extract_image(renderer)) return err({ kind: "extract_failed", cause: "renderer.extract.image missing" });
	try {
		const img = await renderer.extract.image(target);
		if (!img) return err({ kind: "extract_failed", cause: "image was null" });
		return image_to_blob(img as HTMLImageElement);
	} catch (e) {
		return err({ kind: "extract_failed", cause: (e as Error).message ?? String(e) });
	}
};

const try_extract_canvas = async (renderer: Renderer, target: Container): Promise<Result<Blob, ScreenshotError>> => {
	if (!has_extract_canvas(renderer)) return err({ kind: "extract_failed", cause: "renderer.extract.canvas missing" });
	try {
		const canvas = renderer.extract.canvas(target);
		return canvas_to_blob(canvas);
	} catch (e) {
		return err({ kind: "extract_failed", cause: (e as Error).message ?? String(e) });
	}
};

export const make_screenshot = (opts: ScreenshotOpts) => async (): Promise<Blob> => {
	const img_r = await try_extract_image(opts.renderer, opts.target);
	if (img_r.ok) return img_r.value;
	const canvas_r = await try_extract_canvas(opts.renderer, opts.target);
	if (canvas_r.ok) return canvas_r.value;
	const warn = (globalThis as { console?: { warn?: (...a: unknown[]) => void } }).console?.warn;
	if (warn) warn("[forge] screenshot failed:", img_r.error, canvas_r.error); // non-deterministic-ok: debug surface
	return EMPTY_BLOB();
};

export const noop_screenshot = (): (() => Promise<Blob>) => async () => EMPTY_BLOB();
