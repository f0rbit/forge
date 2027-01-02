import { describe, expect, test } from "bun:test";
import { err, ok, type Result } from "@f0rbit/corpus";
import { replay, type ReplayDoc } from "@f0rbit/forge";
import recording from "coin-collector/replays/win.replay.json";
import { create_replay } from "../src/demos/coin-replay.ts";
import {
	create_player,
	events_of,
	initial_state,
	input_lines,
	jumps,
	last_event,
	scene,
	start_view,
	state_of,
	view_from_snapshot,
	type Loaded,
	type PlayerState,
	type View,
} from "../src/demos/coin-scrubber.ts";

const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T => {
	expect(result).toMatchObject({ ok: true });
	return (result as { ok: true; value: T }).value;
};

const load = (): ReplayDoc => unwrap(replay.load(JSON.stringify(recording)));
const events = events_of(load());
const game = () => unwrap(create_replay(load()));
const viewAt = (tick: number) => view_from_snapshot(unwrap(game().seek(tick)));

const settle = async (): Promise<void> => {
	await Promise.resolve();
	await Promise.resolve();
};

const tick_ms = 10;

/** A player over the real simulation, with hand-cranked frames and a canvas that records what it was asked. */
const rig = () => {
	const drawn: View[] = [];
	const frames = new Map<number, (now: number) => void>();
	const loads: ((result: Result<Loaded, string>) => void)[] = [];
	let state: PlayerState = initial_state;
	let disposed = 0;
	let next_id = 0;

	const canvas = {
		draw: (view: View) => void drawn.push(view),
		dispose: () => void disposed++,
	};
	const player = create_player({
		load: () => new Promise((resolve) => loads.push(resolve)),
		frames: {
			request: (frame) => {
				frames.set(++next_id, frame);
				return next_id;
			},
			cancel: (id) => void frames.delete(id),
		},
		tick_ms,
		on_change: (next) => (state = next),
	});

	return {
		player,
		drawn,
		state: () => state,
		disposed: () => disposed,
		loads: () => loads.length,
		pending: () => frames.size,
		frame: (now: number) => {
			const due = [...frames.values()];
			frames.clear();
			due.forEach((frame) => frame(now));
		},
		finish: async (result: Result<Loaded, string> = ok({ replay: game(), canvas })) => {
			loads.at(-1)!(result);
			await settle();
		},
		without_webgl: () => ok({ replay: game(), canvas: null }),
	};
};

describe("recording", () => {
	test("the still drawn before loading is the simulation's tick 0", () => {
		expect(start_view).toEqual(viewAt(0));
	});

	test("the last tick has every coin collected", () => {
		expect(viewAt(200)).toMatchObject({ tick: 200, score: 50, coins: [] });
	});

	test("jumps, listed inputs and the last event come from the recording", () => {
		expect(jumps(events)).toEqual([
			{ tick: 1, label: "1 · move" },
			{ tick: 175, label: "175 · stop" },
		]);
		expect(input_lines(events)).toBe("  1   axis   move.x = 1\n175   axis   move.x = 0");
		expect(last_event(events, 0)).toBeUndefined();
		expect(last_event(events, 174)).toBe(events[0]!);
		expect(last_event(events, 175)).toBe(events[1]!);
		expect(state_of(viewAt(100), events).input).toEqual({ "move.x": 1 });
		expect(state_of(viewAt(200), events).input).toEqual({ "move.x": 0 });
	});

	test("the scene draws each coin left and no trail at the start", () => {
		const circles = (view: View) => scene(view).filter((shape) => "circle" in shape).length;
		expect(circles(start_view)).toBe(5);
		expect(circles(viewAt(200))).toBe(0);
		const trailed = (view: View) => scene(view).some((shape) => "d" in shape && shape.stroke === "--chart-1");
		expect(trailed(start_view)).toBe(false);
		expect(trailed(viewAt(100))).toBe(true);
	});

	test("the Replay format page shows the recording itself", async () => {
		const page = await Bun.file(new URL("../src/content/docs/replay/format.mdx", import.meta.url)).text();
		const block = page.split("```json\n")[1]!.split("\n```")[0]!;
		expect(JSON.parse(block)).toEqual(recording);
	});

	test("the island loads the game and PIXI only on demand", async () => {
		const sources = await Promise.all(
			["../src/components/ReplayScrubber.tsx", "../src/demos/coin-scrubber.ts"].map((path) => Bun.file(new URL(path, import.meta.url)).text()),
		);
		const eager = sources.flatMap((source) => source.match(/^import (?!type )[^;]*?from "[^"]*(coin-replay|coin-canvas|pixi\.js|@f0rbit\/forge)[^"]*";/gm) ?? []);
		expect(eager).toEqual([]);
	});
});

describe("create_player", () => {
	test("loads nothing until the reader does something", () => {
		const t = rig();
		expect(t.loads()).toBe(0);
		expect(t.pending()).toBe(0);
	});

	test("seeks to the last tick asked for while loading, loading once", async () => {
		const t = rig();
		t.player.seek(50);
		t.player.seek(175);
		expect(t.state()).toMatchObject({ status: "loading", tick: 175, view: start_view });
		expect(t.loads()).toBe(1);
		await t.finish();
		expect(t.state()).toMatchObject({ status: "ready", tick: 175, playing: false, gpu: true });
		expect(t.drawn.at(-1)).toEqual(viewAt(175));
	});

	test("plays one tick per fixed step, stops at the end and replays from 0", async () => {
		const t = rig();
		t.player.toggle();
		await t.finish();
		expect(t.state().playing).toBe(true);
		t.frame(1000);
		t.frame(1000 + 30 * tick_ms);
		expect(t.state()).toMatchObject({ tick: 30, playing: true });
		t.frame(1000 + 900 * tick_ms);
		expect(t.state()).toMatchObject({ tick: 200, playing: false, view: { score: 50 } });
		expect(t.pending()).toBe(0);
		t.player.toggle();
		expect(t.state()).toMatchObject({ tick: 0, playing: true, view: start_view, readout: start_view });
	});

	test("keeps the state readout still between steps of a second, and exact when paused", async () => {
		const t = rig();
		t.player.toggle();
		await t.finish();
		const held = t.state().readout;
		t.frame(0);
		t.frame(59 * tick_ms);
		expect(t.state().readout).toBe(held);
		t.frame(60 * tick_ms);
		expect(t.state().readout.tick).toBe(60);
		t.frame(70 * tick_ms);
		t.player.pause();
		expect(t.state()).toMatchObject({ playing: false, readout: { tick: 70 } });
		expect(t.pending()).toBe(0);
	});

	test("steps one tick and clamps to the recording", async () => {
		const t = rig();
		t.player.step();
		await t.finish();
		t.player.step();
		expect(t.state().tick).toBe(2);
		t.player.seek(999);
		expect(t.state().tick).toBe(200);
		t.player.seek(-5);
		expect(t.state().tick).toBe(0);
	});

	test("keeps scrubbing without WebGL", async () => {
		const t = rig();
		t.player.seek(1);
		await t.finish(t.without_webgl());
		t.player.seek(200);
		expect(t.state()).toMatchObject({ gpu: false, readout: { tick: 200, score: 50 } });
	});

	test("a failed load is final, so nothing asks for the cached import again", async () => {
		const t = rig();
		t.player.toggle();
		await t.finish(err("offline"));
		t.player.toggle();
		t.player.seek(175);
		t.player.step();
		expect(t.state()).toMatchObject({ status: "failed", tick: 0, playing: false });
		expect(t.loads()).toBe(1);
	});

	test("dispose cancels playback and releases the canvas", async () => {
		const t = rig();
		t.player.toggle();
		await t.finish();
		t.player.dispose();
		expect(t.pending()).toBe(0);
		expect(t.disposed()).toBe(1);
	});

	test("a load that lands after dispose releases its canvas", async () => {
		const t = rig();
		t.player.seek(1);
		t.player.dispose();
		await t.finish();
		expect(t.disposed()).toBe(1);
		expect(t.drawn).toEqual([]);
	});
});
