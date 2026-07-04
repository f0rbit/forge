export const VERSION = "0.0.1" as const;

import { component, type Component } from "./world.ts";

export { world, component, internal } from "./world.ts";
export type { World, WorldOpts, Component, Id, Query, QueryOpts, ComponentTuple, WorldInternal, SpawnFactory } from "./world.ts";

/** Canonical position component used by `@f0rbit/forge/pixi` sprite + anim sync systems. */
export const pos_c: Component<{ x: number; y: number }> = component<{ x: number; y: number }>("pos");

export { schedule } from "./schedule.ts";
export type { Schedule, Stage, System, Ctx, AddOpts } from "./schedule.ts";

export { time } from "./time.ts";
export type { Time } from "./time.ts";

export { rng } from "./rng.ts";
export type { Rng } from "./rng.ts";

export { resources, resource } from "./resources.ts";
export type { Resources, ResKey } from "./resources.ts";

export { anim, anim_c, atlas_registry_r, anim_events_r } from "./anim.ts";
export type { Anim, AnimData, AnimEvent, AnimEventBuffer, AtlasFrame, AtlasRegistry, AtlasSequences } from "./anim.ts";

export { follow_c, follow_system } from "./follow.ts";
export type { Follow } from "./follow.ts";

export { input, noop_source, scripted, ticked, empty_bindings, merge_bindings } from "./input/index.ts";
export type {
	Input,
	ActionState,
	RawInput,
	InputSource,
	PadIndex,
	Bindings,
	Trigger,
	AxisBinding,
	Action,
} from "./input/index.ts";

export { replay, replay_schema } from "./replay.ts";
export type { ReplayDoc, ActionEvent, ReplayError, Recorder, Player } from "./replay.ts";

export { snapshotter, snapshot_schema } from "./snapshot.ts";
export type { Snapshot, SnapshotMeta, EntitySnap, Snapshotter, TakeOpts, RestoreOpts } from "./snapshot.ts";

export { mem, file, store, save, load, engine_store, bindings_schema, prefs_schema, default_prefs } from "./storage/index.ts";
export type {
	Store,
	Slot,
	SaveHandle,
	SaveSlot,
	StoreError,
	MemOpts,
	FileOpts,
	StoreOpts,
	SaveError,
	EngineStore,
	EngineStoreOpts,
	Prefs,
} from "./storage/index.ts";

export {
	debug,
	debug_noop,
	is_dev,
	debug_pause_r,
	slowmo_r,
	time_controls_cmds,
	make_time_controls,
	replay_builtins,
	replay_export_schema,
	replay_storage_key,
	REPLAY_EXPORT_VERSION,
} from "./debug/index.ts";
export type {
	Debug,
	DebugOpts,
	DebugCmd,
	DebugStats,
	Pin,
	PinKind,
	Color,
	Inspection,
	ComponentInspection,
	DebugPause,
	Slowmo,
	TimeControls,
	TimeControlsDeps,
	ReplayExport,
	ReplayExportError,
	ReplayBuiltinDeps,
	ReplayStorage,
	ReplayAttachPlayer,
} from "./debug/index.ts";

export { palette, palette_noop, builtins, tokenise, parse_line, fuzzy_score, fuzzy_rank } from "./palette/index.ts";
export type { Palette, PaletteOpts, Command, CommandError, CommandRunner, SearchHit, BuiltinDeps, ParsedLine } from "./palette/index.ts";

export type { Vec2 } from "./math.ts";
export { vec2 } from "./math.ts";

export type { EngineError } from "./errors.ts";

export { harness } from "./harness.ts";
export type { Harness, HarnessOpts } from "./harness.ts";
