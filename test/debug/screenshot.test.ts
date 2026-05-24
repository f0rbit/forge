import { describe, expect, test } from "bun:test";
import { Container } from "pixi.js";
import { make_screenshot, noop_screenshot } from "../../src/pixi/screenshot.ts";

const make_fake_blob = (bytes: number): Blob => {
	const arr = new Uint8Array(bytes);
	for (let i = 0; i < bytes; i++) arr[i] = i & 0xff;
	return new Blob([arr], { type: "image/png" });
};

const make_fake_image = (data_url: string): HTMLImageElement => ({ src: data_url }) as unknown as HTMLImageElement;

const data_url_for = (bytes: number): string => {
	const arr = new Uint8Array(bytes);
	for (let i = 0; i < bytes; i++) arr[i] = (i * 17) & 0xff;
	let bin = "";
	for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i] ?? 0);
	const b64 = (globalThis as { btoa?: (s: string) => string }).btoa?.(bin) ?? "";
	return `data:image/png;base64,${b64}`;
};

describe("make_screenshot — extract.image path", () => {
	test("returns a non-empty image/png Blob when renderer.extract.image succeeds", async () => {
		const fake_renderer = {
			extract: {
				image: async (_t: Container) => make_fake_image(data_url_for(64)),
			},
		};
		const target = new Container();
		const shot = make_screenshot({ renderer: fake_renderer as never, target });
		const blob = await shot();
		expect(blob.type).toBe("image/png");
		expect(blob.size).toBeGreaterThan(0);
	});

	test("falls back to extract.canvas when extract.image rejects", async () => {
		const fake_canvas = {
			toBlob: (cb: (b: Blob | null) => void, _type?: string) => {
				cb(make_fake_blob(128));
			},
		};
		const fake_renderer = {
			extract: {
				image: async () => {
					throw new Error("boom");
				},
				canvas: () => fake_canvas,
			},
		};
		const target = new Container();
		const shot = make_screenshot({ renderer: fake_renderer as never, target });
		const blob = await shot();
		expect(blob.type).toBe("image/png");
		expect(blob.size).toBe(128);
	});

	test("returns empty image/png Blob when both paths fail", async () => {
		const fake_renderer = {
			extract: {
				image: async () => {
					throw new Error("nope");
				},
				canvas: () => {
					throw new Error("also nope");
				},
			},
		};
		const target = new Container();
		const shot = make_screenshot({ renderer: fake_renderer as never, target });
		const blob = await shot();
		expect(blob.type).toBe("image/png");
		expect(blob.size).toBe(0);
	});
});

describe("noop_screenshot", () => {
	test("always resolves to an empty image/png Blob", async () => {
		const shot = noop_screenshot();
		const blob = await shot();
		expect(blob.type).toBe("image/png");
		expect(blob.size).toBe(0);
	});
});
