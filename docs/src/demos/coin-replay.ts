import { err, ok, type Result } from "@f0rbit/corpus";
import { harness, pos_c, replay, snapshotter, type ActionEvent, type EngineError, type ReplayDoc, type Snapshot } from "@f0rbit/forge";
import { presets } from "@f0rbit/forge/presets";
import { coin_c, player_c, vel_c } from "coin-collector/src/components.ts";
import { game_plugin } from "coin-collector/src/plugin.ts";
import { score_r } from "coin-collector/src/resources.ts";

export type SeekError = EngineError | { kind: "invalid_tick"; tick: number };

export type CoinReplay = {
	seek: (tick: number) => Result<Snapshot, SeekError>;
	state: () => Result<Snapshot, SeekError>;
	last_event: (tick: number) => ActionEvent | null;
};

const checkpoint_every = 60;

const snapshots = snapshotter().register(pos_c).register(vel_c).register(player_c).register(coin_c).register_resource(score_r);

const createSim = (doc: ReplayDoc) => {
	const sim = harness({ seed: doc.seed, fixed_dt: doc.fixed_dt, bindings: presets.movement_2d });
	game_plugin(sim.world, sim.schedule);
	// Spawn the level up front so tick 0 shows it, and so a restored sim never spawns it twice.
	sim.schedule.run("startup", sim.world, sim.ctx);
	sim.schedule.remove("coin.setup");
	replay.play(doc, sim.input, () => sim.time.tick);
	return sim;
};

type Sim = ReturnType<typeof createSim>;

// The game mutates positions and score in place, so every snapshot crossing this boundary is a copy.
const take = (sim: Sim): Result<Snapshot, EngineError> => {
	const taken = snapshots.take(sim.world, sim.ctx);
	return taken.ok ? ok(structuredClone(taken.value)) : taken;
};

const step = (sim: Sim): void => {
	sim.time.advance(sim.time.fixed_dt);
	sim.schedule.tick(sim.world, sim.ctx);
};

export const create_replay = (doc: ReplayDoc): Result<CoinReplay, EngineError> => {
	const events = doc.frames.flatMap((frame) => frame.events);
	let sim = createSim(doc);
	const initial = take(sim);
	if (!initial.ok) return initial;
	const checkpoints = new Map<number, Snapshot>([[0, initial.value]]);

	// Held input lives in the input layer, not the world, so it is re-injected from the recording.
	const restore = (checkpoint: Snapshot): Result<void, EngineError> => {
		sim = createSim(doc);
		sim.input.inject_actions(events.filter((event) => event.tick <= checkpoint.meta.tick));
		return snapshots.restore(sim.world, structuredClone(checkpoint), sim.ctx);
	};

	const advanceTo = (tick: number): Result<Snapshot, EngineError> => {
		while (sim.time.tick < tick) {
			step(sim);
			if (sim.time.tick % checkpoint_every !== 0) continue;
			const taken = take(sim);
			if (!taken.ok) return taken;
			checkpoints.set(sim.time.tick, taken.value);
		}
		return take(sim);
	};

	const seek = (tick: number): Result<Snapshot, SeekError> => {
		if (!Number.isInteger(tick) || tick < 0) return err({ kind: "invalid_tick", tick });
		const nearest = Math.max(...[...checkpoints.keys()].filter((at) => at <= tick));
		const checkpoint = checkpoints.get(nearest);
		if (checkpoint && (tick < sim.time.tick || nearest > sim.time.tick)) {
			const restored = restore(checkpoint);
			if (!restored.ok) return restored;
		}
		return advanceTo(tick);
	};

	return ok({
		seek,
		state: () => take(sim),
		last_event: (tick) => events.filter((event) => event.tick <= tick).at(-1) ?? null,
	});
};
