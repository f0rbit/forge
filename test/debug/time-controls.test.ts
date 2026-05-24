import { describe, expect, test } from "bun:test";
import {
	debug,
	debug_pause_r,
	input,
	make_time_controls,
	palette,
	resource,
	resources,
	rng,
	schedule,
	slowmo_r,
	time,
	world,
	type Ctx,
	type Resources,
	type Time,
} from "../../src/index.ts";

type Counter = { value: number };
const counter_r = resource<Counter>("test.tick_counter");

type Rig = {
	t: Time;
	res: Resources;
	pal: ReturnType<typeof palette>;
	ctx: Ctx;
	tick_count: () => number;
	advance: (real_dt: number) => void;
	make_tick: () => (real_dt: number) => void;
};

const make_rig = (): Rig => {
	const w = world();
	const sch = schedule();
	const t = time();
	const r = rng(1);
	const res = resources();
	const inp = input();
	const dbg = debug();
	const pal = palette();
	const counter: Counter = { value: 0 };
	res.set(counter_r, counter);

	sch.add("update", w_in => {
		const c = res.get(counter_r);
		if (c.ok) c.value.value += 1;
		void w_in;
	}, "test.tick_counter");

	const ctx: Ctx = { time: t, rng: r, res, input: inp, debug: dbg, palette: pal };

	const raw_tick = (real_dt: number): void => {
		t.advance(real_dt, () => sch.tick(w, ctx));
	};

	const tc = make_time_controls(
		{ res, tick_once: (fdt) => raw_tick(fdt), fixed_dt: () => t.fixed_dt },
		pal.register,
		pal.unregister,
	);

	const wrapped_tick = (real_dt: number): void => {
		if (tc.is_paused()) return;
		raw_tick(real_dt * tc.slowmo_factor());
	};

	return {
		t,
		res,
		pal,
		ctx,
		tick_count: () => counter.value,
		advance: wrapped_tick,
		make_tick: () => wrapped_tick,
	};
};

describe("debug time controls — commands", () => {
	test("/pause sets debug_pause_r.value = true; /resume clears it", async () => {
		const rig = make_rig();
		await rig.pal.exec("pause", rig.ctx);
		const p1 = rig.res.get(debug_pause_r);
		expect(p1.ok).toBe(true);
		if (p1.ok) expect(p1.value.value).toBe(true);

		await rig.pal.exec("resume", rig.ctx);
		const p2 = rig.res.get(debug_pause_r);
		expect(p2.ok).toBe(true);
		if (p2.ok) expect(p2.value.value).toBe(false);
	});

	test("/slowmo <factor> sets slowmo_r.factor", async () => {
		const rig = make_rig();
		await rig.pal.exec("slowmo 0.5", rig.ctx);
		const s = rig.res.get(slowmo_r);
		expect(s.ok).toBe(true);
		if (s.ok) expect(s.value.factor).toBe(0.5);
	});

	test("/normal clears pause and resets slowmo to 1", async () => {
		const rig = make_rig();
		await rig.pal.exec("pause", rig.ctx);
		await rig.pal.exec("slowmo 0.1", rig.ctx);
		await rig.pal.exec("normal", rig.ctx);
		const p = rig.res.get(debug_pause_r);
		const s = rig.res.get(slowmo_r);
		expect(p.ok && p.value.value).toBe(false);
		expect(s.ok && s.value.factor).toBe(1);
	});

	test("/resume also resets slowmo factor to 1", async () => {
		const rig = make_rig();
		await rig.pal.exec("slowmo 0.25", rig.ctx);
		await rig.pal.exec("resume", rig.ctx);
		const s = rig.res.get(slowmo_r);
		expect(s.ok && s.value.factor).toBe(1);
	});

	test("/step requires paused state — errors otherwise", async () => {
		const rig = make_rig();
		const r = await rig.pal.exec("step 3", rig.ctx);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.error.kind).toBe("runtime");
			if (r.error.kind === "runtime") expect(r.error.message).toContain("requires paused");
		}
	});

	test("/step defaults N=1", async () => {
		const rig = make_rig();
		await rig.pal.exec("pause", rig.ctx);
		const r = await rig.pal.exec("step", rig.ctx);
		expect(r.ok).toBe(true);
		expect(rig.tick_count()).toBe(1);
	});

	test("/step N advances exactly N ticks then re-pauses", async () => {
		const rig = make_rig();
		await rig.pal.exec("pause", rig.ctx);
		expect(rig.tick_count()).toBe(0);
		await rig.pal.exec("step 5", rig.ctx);
		expect(rig.tick_count()).toBe(5);
		const p = rig.res.get(debug_pause_r);
		expect(p.ok && p.value.value).toBe(true);
		await rig.pal.exec("step 2", rig.ctx);
		expect(rig.tick_count()).toBe(7);
	});
});

describe("debug time controls — wrapped tick behaviour", () => {
	test("paused tick skips time.advance entirely", () => {
		const rig = make_rig();
		const start_tick = rig.t.tick;
		rig.pal.exec("pause", rig.ctx);
		for (let i = 0; i < 30; i++) rig.advance(1 / 60);
		expect(rig.tick_count()).toBe(0);
		expect(rig.t.tick).toBe(start_tick);
	});

	test("slowmo 0.5 produces half the ticks of normal", () => {
		const rig = make_rig();
		rig.pal.exec("slowmo 0.5", rig.ctx);
		for (let i = 0; i < 60; i++) rig.advance(1 / 60);
		expect(rig.tick_count()).toBe(30);
	});

	test("slowmo 0 effectively pauses (zero accumulator advancement)", () => {
		const rig = make_rig();
		rig.pal.exec("slowmo 0", rig.ctx);
		for (let i = 0; i < 60; i++) rig.advance(1 / 60);
		expect(rig.tick_count()).toBe(0);
	});

	test("/resume after /pause resumes normal flow", async () => {
		const rig = make_rig();
		await rig.pal.exec("pause", rig.ctx);
		for (let i = 0; i < 30; i++) rig.advance(1 / 60);
		expect(rig.tick_count()).toBe(0);
		await rig.pal.exec("resume", rig.ctx);
		for (let i = 0; i < 60; i++) rig.advance(1 / 60);
		expect(rig.tick_count()).toBe(60);
	});

	test("ctx.time.scale is never mutated by time controls", async () => {
		const rig = make_rig();
		expect(rig.ctx.time.scale).toBe(1);
		await rig.pal.exec("pause", rig.ctx);
		expect(rig.ctx.time.scale).toBe(1);
		await rig.pal.exec("slowmo 0.1", rig.ctx);
		expect(rig.ctx.time.scale).toBe(1);
		await rig.pal.exec("resume", rig.ctx);
		expect(rig.ctx.time.scale).toBe(1);
	});

	test("determinism: pause + step + resume + tick == plain tick (same time.tick count)", async () => {
		const a = make_rig();
		for (let i = 0; i < 60; i++) a.advance(1 / 60);
		const a_ticks = a.t.tick;

		const b = make_rig();
		await b.pal.exec("pause", b.ctx);
		await b.pal.exec("step 5", b.ctx);
		await b.pal.exec("resume", b.ctx);
		for (let i = 0; i < 55; i++) b.advance(1 / 60);

		expect(b.t.tick).toBe(a_ticks);
	});
});
