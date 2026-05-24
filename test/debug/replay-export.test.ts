import { describe, expect, test } from "bun:test";
import { ok, err } from "@f0rbit/corpus";
import { z } from "zod";
import {
	component,
	harness,
	replay,
	replay_builtins,
	replay_export_schema,
	replay_storage_key,
	snapshotter,
	type ReplayBuiltinDeps,
	type ReplayStorage,
} from "../../src/index.ts";
import { presets } from "../../src/presets/index.ts";

const pos = component<{ x: number; y: number }>("pos");
const pos_schema = z.object({ x: z.number(), y: z.number() });

const make_mem_storage = (): ReplayStorage & { dump: () => Map<string, string> } => {
	const m = new Map<string, string>();
	return {
		get: key => ok(m.has(key) ? m.get(key) ?? null : null),
		set: (key, value) => {
			m.set(key, value);
			return ok(undefined as unknown as void);
		},
		dump: () => m,
	};
};

const make_rig = (storage?: ReplayStorage, opts?: { app_id?: string; no_snapshot?: boolean }) => {
	const h = harness({ seed: 1, bindings: presets.platformer });
	h.world.spawn([pos, { x: 10, y: 20 }]);
	const snap = snapshotter().register(pos, pos_schema);
	const recorder = replay.record(h.input, h.ctx);
	const deps: ReplayBuiltinDeps = {
		world: h.world,
		snapshotter: opts?.no_snapshot ? null : snap,
		recorder: opts?.no_snapshot ? null : recorder,
		input: h.input,
		get_app_id: () => opts?.app_id ?? "test-app",
		storage,
		now: () => 1700000000000,
	};
	for (const cmd of replay_builtins(deps)) h.palette.register(cmd);
	return { h, snap, recorder, deps };
};

describe("replay-save command", () => {
	test("writes a JSON blob to storage at forge:replay:<app_id>:<name>", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store, { app_id: "my-game" });

		const r = await rig.h.palette.exec("replay-save run-1", rig.h.ctx);
		expect(r.ok).toBe(true);

		const key = "forge:replay:my-game:run-1";
		expect(store.dump().has(key)).toBe(true);

		const raw = store.dump().get(key);
		expect(raw).toBeDefined();
		const parsed = JSON.parse(raw as string);
		const validated = replay_export_schema.safeParse(parsed);
		expect(validated.success).toBe(true);
		if (validated.success) {
			expect(validated.data.version).toBe(1);
			expect(validated.data.app_id).toBe("my-game");
			expect(validated.data.name).toBe("run-1");
			expect(typeof validated.data.timestamp).toBe("number");
			expect(validated.data.snapshot).toBeDefined();
			expect(validated.data.replay).toBeDefined();
		}
	});

	test("contains the four shape fields: snapshot, replay, head_tick, app_id", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store);
		await rig.h.palette.exec("replay-save foo", rig.h.ctx);
		const raw = store.dump().get(replay_storage_key("test-app", "foo")) ?? "";
		const obj = JSON.parse(raw);
		expect(obj.app_id).toBe("test-app");
		expect(obj.snapshot).toBeDefined();
		expect(obj.replay).toBeDefined();
		expect(typeof obj.head_tick).toBe("number");
	});

	test("returns disabled error when no snapshotter configured", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store, { no_snapshot: true });
		const r = await rig.h.palette.exec("replay-save foo", rig.h.ctx);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.error.kind).toBe("runtime");
			if (r.error.kind === "runtime") {
				expect(r.error.message).toContain("replay disabled");
				expect(r.error.message).toContain("snapshotter");
			}
		}
	});
});

describe("replay-load command", () => {
	test("restores snapshot — entity state matches saved", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store);
		await rig.h.palette.exec("replay-save snap-1", rig.h.ctx);

		const ids = Array.from(rig.h.world.query([pos] as const).collect());
		const [id, p] = ids[0]!;
		expect(p.x).toBe(10);
		expect(p.y).toBe(20);

		const set_r = rig.h.world.set(id, pos, { x: 999, y: -1 });
		expect(set_r.ok).toBe(true);

		const moved = rig.h.world.get(id, pos);
		if (moved.ok) expect(moved.value.x).toBe(999);

		const r = await rig.h.palette.exec("replay-load snap-1", rig.h.ctx);
		expect(r.ok).toBe(true);

		const restored = Array.from(rig.h.world.query([pos] as const).collect());
		expect(restored.length).toBe(1);
		const [, rp] = restored[0]!;
		expect(rp.x).toBe(10);
		expect(rp.y).toBe(20);
	});

	test("returns not_found error for nonexistent key", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store);
		const r = await rig.h.palette.exec("replay-load no-such-replay", rig.h.ctx);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.error.kind).toBe("runtime");
			if (r.error.kind === "runtime") expect(r.error.message).toContain("not found");
		}
	});

	test("returns disabled error when no snapshotter configured", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store, { no_snapshot: true });
		const r = await rig.h.palette.exec("replay-load foo", rig.h.ctx);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.error.kind).toBe("runtime");
			if (r.error.kind === "runtime") expect(r.error.message).toContain("replay disabled");
		}
	});

	test("attaches a player that replays subsequent input from the log", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store);

		rig.h.input.pump([{ kind: "key.down", code: "Space", pad: null, t: 0 }]);
		rig.h.time.advance(1 / 60);
		rig.h.input.pump([{ kind: "key.up", code: "Space", pad: null, t: 0 }]);
		rig.h.time.advance(1 / 60);

		await rig.h.palette.exec("replay-save with-input", rig.h.ctx);
		const raw = store.dump().get(replay_storage_key("test-app", "with-input")) ?? "";
		const parsed = JSON.parse(raw);
		expect(parsed.replay.frames.length).toBeGreaterThan(0);

		const events_total = parsed.replay.frames.flatMap((f: { events: unknown[] }) => f.events).length;
		expect(events_total).toBeGreaterThan(0);
	});
});

describe("round-trip — save, mutate, load yields original state", () => {
	test("entity component state is identical after save -> mutate -> load", async () => {
		const store = make_mem_storage();
		const rig = make_rig(store);

		const before = Array.from(rig.h.world.query([pos] as const).collect()).map(([id, p]) => ({ id, p: { ...p } }));
		expect(before[0]?.p).toEqual({ x: 10, y: 20 });

		await rig.h.palette.exec("replay-save trip", rig.h.ctx);

		for (const [id] of rig.h.world.query([pos] as const).collect()) {
			rig.h.world.set(id, pos, { x: -100, y: -100 });
		}
		rig.h.world.spawn([pos, { x: 7, y: 7 }]);

		const dirty = Array.from(rig.h.world.query([pos] as const).collect());
		expect(dirty.length).toBeGreaterThan(before.length);

		const r = await rig.h.palette.exec("replay-load trip", rig.h.ctx);
		expect(r.ok).toBe(true);

		const after = Array.from(rig.h.world.query([pos] as const).collect()).map(([id, p]) => ({ id, p: { ...p } }));
		expect(after).toEqual(before);
	});
});

describe("storage error propagation", () => {
	test("storage_unavailable surfaces as runtime error", async () => {
		const failing: ReplayStorage = {
			get: () => err({ kind: "storage_unavailable" }),
			set: () => err({ kind: "storage_unavailable" }),
		};
		const rig = make_rig(failing);
		const r = await rig.h.palette.exec("replay-save x", rig.h.ctx);
		expect(r.ok).toBe(false);
		if (!r.ok) {
			expect(r.error.kind).toBe("runtime");
			if (r.error.kind === "runtime") expect(r.error.message).toContain("localStorage");
		}
	});

	test("malformed JSON in storage surfaces as parse failure", async () => {
		const store = make_mem_storage();
		store.set(replay_storage_key("test-app", "broken"), "{ not valid");
		const rig = make_rig(store);
		const r = await rig.h.palette.exec("replay-load broken", rig.h.ctx);
		expect(r.ok).toBe(false);
		if (!r.ok && r.error.kind === "runtime") {
			expect(r.error.message).toContain("parse failed");
		}
	});

	test("schema-violating payload surfaces as validation failure", async () => {
		const store = make_mem_storage();
		store.set(
			replay_storage_key("test-app", "bad-schema"),
			JSON.stringify({ version: 1, app_id: "test-app", name: "bad-schema", timestamp: 0, head_tick: 0, snapshot: {}, replay: {} }),
		);
		const rig = make_rig(store);
		const r = await rig.h.palette.exec("replay-load bad-schema", rig.h.ctx);
		expect(r.ok).toBe(false);
		if (!r.ok && r.error.kind === "runtime") {
			expect(r.error.message).toContain("validation failed");
		}
	});
});

describe("replay_storage_key", () => {
	test("formats key as forge:replay:<app_id>:<name>", () => {
		expect(replay_storage_key("my-game", "run-1")).toBe("forge:replay:my-game:run-1");
		expect(replay_storage_key("default", "x")).toBe("forge:replay:default:x");
	});
});
