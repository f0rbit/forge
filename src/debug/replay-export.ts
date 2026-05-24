import { ok, err, try_catch, type Result } from "@f0rbit/corpus";
import { z } from "zod";
import type { World } from "../world.ts";
import type { Snapshot, Snapshotter } from "../snapshot.ts";
import type { Input } from "../input/input.ts";
import type { Recorder, Player, ReplayDoc } from "../replay.ts";
import { replay, replay_schema } from "../replay.ts";
import { snapshot_schema } from "../snapshot.ts";
import type { Command, CommandError } from "../palette/types.ts";

export const REPLAY_EXPORT_VERSION = 1 as const;

export const replay_export_schema = z.object({
	version: z.literal(REPLAY_EXPORT_VERSION),
	app_id: z.string(),
	name: z.string(),
	timestamp: z.number().int(),
	head_tick: z.number().int().nonnegative(),
	snapshot: snapshot_schema,
	replay: replay_schema,
});

export type ReplayExport = z.infer<typeof replay_export_schema>;

export type ReplayExportError =
	| { kind: "replay_disabled" }
	| { kind: "storage_unavailable" }
	| { kind: "storage_write_failed"; message: string }
	| { kind: "storage_read_failed"; message: string }
	| { kind: "not_found"; key: string }
	| { kind: "parse_failed"; message: string }
	| { kind: "validation_failed"; issues: readonly string[] };

export type ReplayAttachPlayer = (doc: ReplayDoc) => Player;

export type ReplayBuiltinDeps = {
	world: World;
	snapshotter: Snapshotter | null;
	recorder: Recorder | null;
	input: Input;
	get_app_id: () => string;
	attach_player?: ReplayAttachPlayer;
	now?: () => number;
	storage?: ReplayStorage;
};

export type ReplayStorage = {
	get: (key: string) => Result<string | null, ReplayExportError>;
	set: (key: string, value: string) => Result<void, ReplayExportError>;
};

const default_now = (): number => {
	const d = (globalThis as { Date?: { now: () => number } }).Date;
	return d ? d.now() : 0;
};

const browser_storage = (): ReplayStorage => {
	const g = globalThis as { localStorage?: Storage };
	const ls = g.localStorage;
	if (!ls) {
		return {
			get: () => err({ kind: "storage_unavailable" }),
			set: () => err({ kind: "storage_unavailable" }),
		};
	}
	return {
		get: key => try_catch<string | null, ReplayExportError>(
			() => ls.getItem(key),
			e => ({ kind: "storage_read_failed", message: e instanceof Error ? e.message : String(e) }),
		),
		set: (key, value) => try_catch<void, ReplayExportError>(
			() => {
				ls.setItem(key, value);
			},
			e => ({ kind: "storage_write_failed", message: e instanceof Error ? e.message : String(e) }),
		),
	};
};

export const replay_storage_key = (app_id: string, name: string): string =>
	`forge:replay:${app_id}:${name}`;

const name_args = z.tuple([z.string()]);

const to_runtime = (e: ReplayExportError): CommandError => {
	if (e.kind === "replay_disabled") return { kind: "runtime", message: "replay disabled: pass replay: { snapshotter } to boot()" };
	if (e.kind === "storage_unavailable") return { kind: "runtime", message: "replay disabled: localStorage unavailable" };
	if (e.kind === "not_found") return { kind: "runtime", message: `replay not found: ${e.key}` };
	if (e.kind === "parse_failed") return { kind: "runtime", message: `parse failed: ${e.message}` };
	if (e.kind === "validation_failed") return { kind: "runtime", message: `validation failed: ${e.issues.join(", ")}` };
	if (e.kind === "storage_read_failed") return { kind: "runtime", message: `storage read failed: ${e.message}` };
	return { kind: "runtime", message: `storage write failed: ${e.message}` };
};

const save_replay = (
	deps: ReplayBuiltinDeps,
	store: ReplayStorage,
	now: () => number,
	name: string,
	snapshot: Snapshot,
	doc: ReplayDoc,
	head_tick: number,
): Result<string, ReplayExportError> => {
	const app_id = deps.get_app_id();
	const payload = {
		version: REPLAY_EXPORT_VERSION,
		app_id,
		name,
		timestamp: now(),
		head_tick,
		snapshot,
		replay: doc,
	};
	const key = replay_storage_key(app_id, name);
	const json = JSON.stringify(payload);
	const wrote = store.set(key, json);
	if (!wrote.ok) return err(wrote.error);
	return ok(key);
};

const load_replay = (
	store: ReplayStorage,
	key: string,
): Result<ReplayExport, ReplayExportError> => {
	const raw = store.get(key);
	if (!raw.ok) return err(raw.error);
	if (raw.value === null) return err({ kind: "not_found", key });
	const parsed = try_catch<unknown, ReplayExportError>(
		() => JSON.parse(raw.value as string),
		e => ({ kind: "parse_failed", message: e instanceof Error ? e.message : String(e) }),
	);
	if (!parsed.ok) return err(parsed.error);
	const validated = replay_export_schema.safeParse(parsed.value);
	if (!validated.success) {
		const issues = validated.error.issues.map(i => `${i.path.join(".") || "<root>"}: ${i.message}`);
		return err({ kind: "validation_failed", issues });
	}
	return ok(validated.data as ReplayExport);
};

const replay_save_cmd = (deps: ReplayBuiltinDeps): Command<readonly [string]> => {
	const store = deps.storage ?? browser_storage();
	const now = deps.now ?? default_now;
	return {
		name: "replay-save",
		desc: "save current snapshot + recorded input log to localStorage as <name>",
		args: name_args,
		run: ([name], ctx) => {
			if (!deps.snapshotter || !deps.recorder) return err(to_runtime({ kind: "replay_disabled" }));
			const taken = deps.snapshotter.take(deps.world, { time: ctx.time, rng: ctx.rng, res: ctx.res });
			if (!taken.ok) return err({ kind: "runtime", message: `snapshot failed: ${taken.error.kind}` });
			const doc = deps.recorder.dump();
			const saved = save_replay(deps, store, now, name, taken.value, doc, ctx.time.tick);
			if (!saved.ok) return err(to_runtime(saved.error));
			return ok(`saved replay to ${saved.value}`);
		},
	};
};

const replay_load_cmd = (deps: ReplayBuiltinDeps): Command<readonly [string]> => {
	const store = deps.storage ?? browser_storage();
	return {
		name: "replay-load",
		desc: "restore snapshot + replay input log from localStorage <name>",
		args: name_args,
		run: ([name], ctx) => {
			if (!deps.snapshotter) return err(to_runtime({ kind: "replay_disabled" }));
			const key = replay_storage_key(deps.get_app_id(), name);
			const loaded = load_replay(store, key);
			if (!loaded.ok) return err(to_runtime(loaded.error));
			const exp = loaded.value;
			const restored = deps.snapshotter.restore(deps.world, exp.snapshot, { time: ctx.time, rng: ctx.rng, res: ctx.res });
			if (!restored.ok) return err({ kind: "runtime", message: `restore failed: ${restored.error.kind}` });
			if (deps.attach_player) {
				deps.attach_player(exp.replay);
			} else {
				replay.play(exp.replay, deps.input, () => ctx.time.tick);
			}
			return ok(`loaded replay from ${key} (head_tick=${exp.head_tick})`);
		},
	};
};

export const replay_builtins = (deps: ReplayBuiltinDeps): readonly Command<any>[] => [
	replay_save_cmd(deps),
	replay_load_cmd(deps),
];

export const __test_only__ = {
	browser_storage,
	save_replay,
	load_replay,
};
