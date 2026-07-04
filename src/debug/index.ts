export { debug, debug_noop } from "./debug.ts";
export type { Debug, DebugOpts } from "./debug.ts";
export { is_dev, resolve_dev_mode } from "./dev-mode.ts";
export type { DevSignals } from "./dev-mode.ts";
export {
	debug_pause_r,
	slowmo_r,
	time_controls_cmds,
	make_time_controls,
} from "./time-controls.ts";
export type {
	DebugPause,
	Slowmo,
	TimeControls,
	TimeControlsDeps,
} from "./time-controls.ts";
export type {
	Color,
	DebugCmd,
	DebugStats,
	Pin,
	PinKind,
	ComponentInspection,
	Inspection,
} from "./types.ts";
export { make_debug_surface, resolve_debug } from "./surface.ts";
export type { DebugSurfaceOpts, ResolvedDebugOpts, DebugSurface, DebugSurfaceDeps, ForgeGlobal } from "./surface.ts";

export {
	replay_builtins,
	replay_export_schema,
	replay_storage_key,
	REPLAY_EXPORT_VERSION,
} from "./replay-export.ts";
export type {
	ReplayExport,
	ReplayExportError,
	ReplayBuiltinDeps,
	ReplayStorage,
	ReplayAttachPlayer,
} from "./replay-export.ts";
