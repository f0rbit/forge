import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	component,
	palette,
	resources,
	rng,
	schedule,
	time,
	world,
	type Ctx,
} from "../../src/index.ts";
import { debug, debug_noop, make_debug_surface, resolve_debug } from "../../src/debug/index.ts";

const pos = component<{ x: number; y: number }>("pos");

type Logged = { args: unknown[] };

const install_console_capture = () => {
	const console_ = (globalThis as { console: Console }).console;
	const orig_log = console_.log.bind(console_);
	const logs: Logged[] = [];
	console_.log = ((...args: unknown[]) => {
		logs.push({ args });
	}) as Console["log"];
	return {
		logs,
		restore: () => {
			console_.log = orig_log;
		},
	};
};

const make_rig = (opts?: { screenshot_bytes?: number }) => {
	const w = world();
	w.spawn([pos, { x: 1, y: 2 }]);
	w.spawn([pos, { x: 3, y: 4 }]);
	const sch = schedule();
	const t = time();
	const r = rng(1);
	const res = resources();
	const pal = palette();
	const blob = new Blob([new Uint8Array(opts?.screenshot_bytes ?? 32)], { type: "image/png" });
	const screenshot = async () => blob;
	const ctx: Ctx = { time: t, rng: r, res, input: { advance: () => {} } as unknown as Ctx["input"], debug: debug_noop(), palette: pal };
	void ctx;
	return { w, sch, t, r, res, pal, screenshot, blob };
};

describe("resolve_debug", () => {
	test("undefined → disabled", () => {
		expect(resolve_debug(undefined)).toEqual({ enabled: false, global: false, screenshot: false });
	});
	test("false → disabled", () => {
		expect(resolve_debug(false)).toEqual({ enabled: false, global: false, screenshot: false });
	});
	test("true → all tiers on", () => {
		expect(resolve_debug(true)).toEqual({ enabled: true, global: true, screenshot: true });
	});
	test("object → respects explicit false; defaults true", () => {
		expect(resolve_debug({ global: false })).toEqual({ enabled: true, global: false, screenshot: true });
		expect(resolve_debug({ screenshot: false })).toEqual({ enabled: true, global: true, screenshot: false });
		expect(resolve_debug({})).toEqual({ enabled: true, global: true, screenshot: true });
	});
});

describe("make_debug_surface — __forge global gate", () => {
	const FORGE_KEY = "__forge";
	const g = () => globalThis as Record<string, unknown>;

	afterEach(() => {
		delete g()[FORGE_KEY];
	});

	test("when disabled (debug: false), __forge is NOT set on globalThis", () => {
		const rig = make_rig();
		const opts = resolve_debug(false);
		make_debug_surface({ world: rig.w, res: rig.res, schedule: rig.sch, time: rig.t, rng: rig.r, palette: rig.pal, screenshot: rig.screenshot }, opts);
		expect(g()[FORGE_KEY]).toBeUndefined();
	});

	test("when enabled, __forge IS set with the expected shape", () => {
		const rig = make_rig();
		const opts = resolve_debug(true);
		make_debug_surface({ world: rig.w, res: rig.res, schedule: rig.sch, time: rig.t, rng: rig.r, palette: rig.pal, screenshot: rig.screenshot }, opts);
		const forge = g()[FORGE_KEY] as Record<string, unknown> | undefined;
		expect(forge).toBeDefined();
		expect(forge?.world).toBe(rig.w);
		expect(forge?.res).toBe(rig.res);
		expect(forge?.schedule).toBe(rig.sch);
		expect(forge?.time).toBe(rig.t);
		expect(forge?.rng).toBe(rig.r);
		expect(forge?.palette).toBe(rig.pal);
		expect(typeof forge?.screenshot).toBe("function");
	});

	test("when global: false, palette commands still register but __forge stays unset", () => {
		const rig = make_rig();
		const opts = resolve_debug({ global: false });
		make_debug_surface({ world: rig.w, res: rig.res, schedule: rig.sch, time: rig.t, rng: rig.r, palette: rig.pal, screenshot: rig.screenshot }, opts);
		expect(g()[FORGE_KEY]).toBeUndefined();
		expect(rig.pal.get("dump-state")).toBeDefined();
		expect(rig.pal.get("screenshot")).toBeDefined();
	});

	test("dispose removes __forge and unregisters commands", () => {
		const rig = make_rig();
		const opts = resolve_debug(true);
		const surface = make_debug_surface({ world: rig.w, res: rig.res, schedule: rig.sch, time: rig.t, rng: rig.r, palette: rig.pal, screenshot: rig.screenshot }, opts);
		expect(g()[FORGE_KEY]).toBeDefined();
		// also exercise the disposer
		surface.dispose();
		expect(g()[FORGE_KEY]).toBeUndefined();
		expect(rig.pal.get("dump-state")).toBeUndefined();
		expect(rig.pal.get("screenshot")).toBeUndefined();
	});
});

describe("/dump-state palette command", () => {
	let cap: ReturnType<typeof install_console_capture>;
	beforeEach(() => {
		cap = install_console_capture();
	});
	afterEach(() => {
		cap.restore();
		delete (globalThis as Record<string, unknown>).__forge;
	});

	test("emits valid JSON with entities + components + time", async () => {
		const rig = make_rig();
		const opts = resolve_debug(true);
		make_debug_surface({ world: rig.w, res: rig.res, schedule: rig.sch, time: rig.t, rng: rig.r, palette: rig.pal, screenshot: rig.screenshot }, opts);
		const ctx: Ctx = {
			time: rig.t,
			rng: rig.r,
			res: rig.res,
			input: { advance: () => {} } as unknown as Ctx["input"],
			debug: debug({ enabled: true, dev: true }),
			palette: rig.pal,
		};
		const r = await rig.pal.exec("dump-state", ctx);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		const parsed = JSON.parse(r.value);
		expect(parsed.entities).toBe(2);
		expect(parsed.components.pos).toBe(2);
		expect(parsed.time.tick).toBe(0);
		expect(parsed.time.scale).toBe(1);
		expect(cap.logs.length).toBeGreaterThan(0);
	});
});

describe("/screenshot palette command", () => {
	let cap: ReturnType<typeof install_console_capture>;
	beforeEach(() => {
		cap = install_console_capture();
	});
	afterEach(() => {
		cap.restore();
		delete (globalThis as Record<string, unknown>).__forge;
	});

	test("--console flag logs a data URL to console", async () => {
		const rig = make_rig({ screenshot_bytes: 16 });
		const opts = resolve_debug(true);
		make_debug_surface({ world: rig.w, res: rig.res, schedule: rig.sch, time: rig.t, rng: rig.r, palette: rig.pal, screenshot: rig.screenshot }, opts);
		const ctx: Ctx = {
			time: rig.t,
			rng: rig.r,
			res: rig.res,
			input: { advance: () => {} } as unknown as Ctx["input"],
			debug: debug({ enabled: true, dev: true }),
			palette: rig.pal,
		};
		const r = await rig.pal.exec("screenshot --console", ctx);
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect(r.value).toContain("logged data url");
		const logged = cap.logs.find(l => l.args[0] === "[forge:screenshot]");
		expect(logged).toBeDefined();
		const url = logged?.args[1] as string;
		expect(url.startsWith("data:image/png;")).toBe(true);
	});

	test("returns runtime error on empty blob", async () => {
		const rig = make_rig({ screenshot_bytes: 0 });
		const opts = resolve_debug(true);
		make_debug_surface({ world: rig.w, res: rig.res, schedule: rig.sch, time: rig.t, rng: rig.r, palette: rig.pal, screenshot: rig.screenshot }, opts);
		const ctx: Ctx = {
			time: rig.t,
			rng: rig.r,
			res: rig.res,
			input: { advance: () => {} } as unknown as Ctx["input"],
			debug: debug({ enabled: true, dev: true }),
			palette: rig.pal,
		};
		const r = await rig.pal.exec("screenshot", ctx);
		expect(r.ok).toBe(false);
		if (!r.ok) expect(r.error.kind).toBe("runtime");
	});
});
