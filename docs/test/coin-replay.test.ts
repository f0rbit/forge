import { describe, expect, test } from "bun:test";
import { harness, pos_c, replay, snapshotter, type ReplayDoc } from "@f0rbit/forge";
import { presets } from "@f0rbit/forge/presets";
import { coin_c, player_c, vel_c } from "coin-collector/src/components.ts";
import { game_plugin } from "coin-collector/src/plugin.ts";
import { score_r } from "coin-collector/src/resources.ts";
import recording from "coin-collector/replays/win.replay.json";
import { create_replay } from "../src/demos/coin-replay.ts";

const last_tick = 200;
const ticks = Array.from({ length: last_tick + 1 }, (_, tick) => tick);

const load = (): ReplayDoc => {
	const doc = replay.load(JSON.stringify(recording));
	expect(doc.ok).toBe(true);
	return (doc as Extract<typeof doc, { ok: true }>).value;
};

const unwrap = <T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T => {
	expect(result).toMatchObject({ ok: true });
	return (result as { ok: true; value: T }).value;
};

// The game as coin-collector runs it, stepped once from start to finish with no seeking.
const straightRun = (doc: ReplayDoc): string[] => {
	const sim = harness({ seed: doc.seed, fixed_dt: doc.fixed_dt, bindings: presets.movement_2d });
	const snapshots = snapshotter().register(pos_c).register(vel_c).register(player_c).register(coin_c).register_resource(score_r);
	const record = (): string => JSON.stringify(unwrap(snapshots.take(sim.world, sim.ctx)));
	game_plugin(sim.world, sim.schedule);
	replay.play(doc, sim.input, () => sim.time.tick);

	// Tick 0 is the spawned level, which a straight run only reaches inside its first tick.
	const level = harness({ seed: doc.seed, fixed_dt: doc.fixed_dt });
	game_plugin(level.world, level.schedule);
	level.schedule.run("startup", level.world, level.ctx);
	const initial = JSON.stringify(unwrap(snapshots.take(level.world, level.ctx)));

	return ticks.map((tick) => {
		if (tick === 0) return initial;
		sim.time.advance(doc.fixed_dt);
		sim.schedule.tick(sim.world, sim.ctx);
		return record();
	});
};

const expected = straightRun(load());

const open = () => unwrap(create_replay(load()));

const seekAll = (order: readonly number[]): void => {
	const sim = open();
	order.forEach((tick) => {
		expect(JSON.stringify(unwrap(sim.seek(tick)))).toBe(expected[tick]!);
	});
};

describe("create_replay", () => {
	test("seeking forwards matches a straight run", () => seekAll(ticks));

	test("seeking backwards matches a straight run", () => seekAll([last_tick, ...ticks.toReversed()]));

	// 83 is coprime with 201, so this visits every tick once in a scattered, repeatable order.
	test("seeking at random matches a straight run", () => seekAll(ticks.map((tick) => (tick * 83) % ticks.length)));

	test("a first seek past several checkpoints matches a straight run", () => seekAll([last_tick, 61, 180, 0, 119]));

	test("state() reports the last seek, and every coin is collected by the end", () => {
		const sim = open();
		unwrap(sim.seek(last_tick));
		const state = unwrap(sim.state());
		expect(state.meta.tick).toBe(last_tick);
		expect(state.resources["coin.score"]).toEqual({ value: 50 });
	});

	test("last_event returns the latest recorded event at or before a tick", () => {
		const sim = open();
		expect(sim.last_event(0)).toBeNull();
		expect(sim.last_event(1)).toMatchObject({ tick: 1, value: 1 });
		expect(sim.last_event(174)).toMatchObject({ tick: 1 });
		expect(sim.last_event(last_tick)).toMatchObject({ tick: 175, value: 0 });
		expect(load().frames.map((frame) => frame.tick)).toEqual([1, 175]);
	});

	test("seek rejects ticks that are not whole and non-negative", () => {
		const sim = open();
		expect(sim.seek(-1)).toMatchObject({ ok: false, error: { kind: "invalid_tick" } });
		expect(sim.seek(1.5)).toMatchObject({ ok: false, error: { kind: "invalid_tick" } });
	});
});
