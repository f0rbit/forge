import { describe, expect, test } from "bun:test";
import { Container, Text } from "pixi.js";
import { world, time, rng, resources, input, palette_noop, debug, type Ctx } from "../../src/index.ts";
import { vec2 } from "../../src/math.ts";
import { debug_pixi } from "../../src/pixi/index.ts";

const make_ctx = (dbg: ReturnType<typeof debug>): Ctx => ({
	time: time(),
	rng: rng(1),
	res: resources(),
	input: input(),
	debug: dbg,
	palette: palette_noop(),
});

describe("debug_pixi", () => {
	test("drains debug.frame() and renders into overlay container", () => {
		const w = world();
		const overlay = new Container();
		const dbg = debug({ enabled: true, dev: true });
		const sys = debug_pixi({ overlay, dev: true });
		const ctx = make_ctx(dbg);

		dbg.line(vec2(0, 0), vec2(10, 10), "white");
		dbg.text(vec2(50, 60), "hello");
		sys(w, ctx);

		expect(overlay.visible).toBe(true);
		expect(overlay.children.length).toBeGreaterThan(0);
	});

	test("hides overlay when debug.enabled is false", () => {
		const w = world();
		const overlay = new Container();
		const dbg = debug({ enabled: false, dev: true });
		const sys = debug_pixi({ overlay, dev: true });
		const ctx = make_ctx(dbg);
		sys(w, ctx);
		expect(overlay.visible).toBe(false);
	});

	test("__DEV__=false installs as no-op (overlay untouched)", () => {
		const w = world();
		const overlay = new Container();
		const before = overlay.children.length;
		const dbg = debug({ enabled: true, dev: false });
		const sys = debug_pixi({ overlay, dev: false });
		const ctx = make_ctx(dbg);
		sys(w, ctx);
		expect(overlay.children.length).toBe(before);
	});

	test("stats HUD anchors bottom-left when a view getter is provided", () => {
		const overlay = new Container();
		let h = 360;
		debug_pixi({ overlay, dev: true, view: () => ({ width: 640, height: h }) });
		const hud = overlay.children.find(c => c instanceof Text) as Text;
		expect(hud.position.x).toBe(8);
		expect(hud.position.y).toBe(352);
		expect(hud.anchor.y).toBe(1);
	});

	test("stats HUD re-anchors when the canvas height changes", () => {
		const w = world();
		const overlay = new Container();
		const dbg = debug({ enabled: true, dev: true });
		let h = 360;
		const sys = debug_pixi({ overlay, dev: true, view: () => ({ width: 640, height: h }) });
		const ctx = make_ctx(dbg);
		const hud = overlay.children.find(c => c instanceof Text) as Text;

		sys(w, ctx);
		expect(hud.position.y).toBe(352);

		h = 720;
		sys(w, ctx);
		expect(hud.position.y).toBe(712);
	});

	test("stats HUD falls back to top-left without a view getter", () => {
		const overlay = new Container();
		debug_pixi({ overlay, dev: true });
		const hud = overlay.children.find(c => c instanceof Text) as Text;
		expect(hud.position.x).toBe(8);
		expect(hud.position.y).toBe(8);
		expect(hud.anchor.y).toBe(0);
	});

	test("renders pinned per-entity labels", () => {
		const w = world();
		const overlay = new Container();
		const dbg = debug({ enabled: true, dev: true });
		const sys = debug_pixi({ overlay, dev: true });
		const ctx = make_ctx(dbg);

		const id = w.spawn();
		dbg.pin(id, { kind: "label", data: "boss", ttl: 60 });
		sys(w, ctx);
		expect(overlay.children.length).toBeGreaterThan(0);
	});
});
