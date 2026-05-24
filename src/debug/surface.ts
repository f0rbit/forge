import type { Resources } from "../resources.ts";
import type { Schedule } from "../schedule.ts";
import type { Time } from "../time.ts";
import type { Rng } from "../rng.ts";
import type { World } from "../world.ts";
import type { Palette } from "../palette/palette.ts";
import type { Command } from "../palette/types.ts";
import { ok, err } from "@f0rbit/corpus";
import { z } from "zod";
import { internal } from "../world.ts";

export type ForgeGlobal = {
	world: World;
	res: Resources;
	schedule: Schedule;
	time: Time;
	rng: Rng;
	palette: Palette;
	screenshot: () => Promise<Blob>;
};

export type DebugSurfaceOpts = {
	global?: boolean;
	screenshot?: boolean;
};

export type ResolvedDebugOpts = {
	enabled: boolean;
	global: boolean;
	screenshot: boolean;
};

export const resolve_debug = (raw: boolean | DebugSurfaceOpts | undefined): ResolvedDebugOpts => {
	if (raw === undefined || raw === false) return { enabled: false, global: false, screenshot: false };
	if (raw === true) return { enabled: true, global: true, screenshot: true };
	return {
		enabled: true,
		global: raw.global !== false,
		screenshot: raw.screenshot !== false,
	};
};

export type DebugSurfaceDeps = {
	world: World;
	res: Resources;
	schedule: Schedule;
	time: Time;
	rng: Rng;
	palette: Palette;
	screenshot: () => Promise<Blob>;
};

export type DebugSurface = {
	dispose: () => void;
};

const empty_args = z.tuple([]);
const screenshot_args = z.union([z.tuple([]), z.tuple([z.string()])]);

type ScreenshotArgs = z.infer<typeof screenshot_args>;

const trigger_download = (blob: Blob, name: string): boolean => {
	const URL_ = (globalThis as { URL?: { createObjectURL?: (b: Blob) => string; revokeObjectURL?: (u: string) => void } }).URL;
	const doc = (globalThis as { document?: Document }).document;
	if (!URL_ || !URL_.createObjectURL || !doc || !doc.createElement) return false;
	const url = URL_.createObjectURL(blob);
	const a = doc.createElement("a") as HTMLAnchorElement;
	a.href = url;
	a.download = name;
	a.style.display = "none";
	const body = doc.body;
	if (body && body.appendChild) body.appendChild(a);
	a.click();
	if (body && body.removeChild) body.removeChild(a);
	if (URL_.revokeObjectURL) URL_.revokeObjectURL(url);
	return true;
};

const bytes_to_base64 = (bytes: Uint8Array): string | null => {
	const btoa_ = (globalThis as { btoa?: (s: string) => string }).btoa;
	let bin = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		const slice = bytes.subarray(i, i + chunk);
		bin += String.fromCharCode.apply(null, slice as unknown as number[]);
	}
	if (btoa_) return btoa_(bin);
	const Buffer_ = (globalThis as { Buffer?: { from: (b: Uint8Array) => { toString: (e: string) => string } } }).Buffer;
	if (Buffer_) return Buffer_.from(bytes).toString("base64");
	return null;
};

const blob_to_data_url = async (blob: Blob): Promise<string | null> => {
	const buf = await blob.arrayBuffer();
	const bytes = new Uint8Array(buf);
	const b64 = bytes_to_base64(bytes);
	if (b64 === null) return null;
	const mime = blob.type || "application/octet-stream";
	return `data:${mime};base64,${b64}`;
};

const screenshot_cmd = (deps: DebugSurfaceDeps): Command<ScreenshotArgs> => ({
	name: "screenshot",
	desc: "capture a PNG of the current frame (default: downloads; pass --console to log a data URL)",
	args: screenshot_args,
	run: async args => {
		const flag = args.length === 0 ? undefined : args[0];
		const blob = await deps.screenshot();
		if (blob.size === 0) return err({ kind: "runtime", message: "screenshot returned empty blob" });
		if (flag === "--console") {
			const url = await blob_to_data_url(blob);
			if (url === null) return err({ kind: "runtime", message: "no base64 encoder available (need btoa or Buffer)" });
			const log = (globalThis as { console?: { log?: (...a: unknown[]) => void } }).console?.log;
			if (log) log("[forge:screenshot]", url); // non-deterministic-ok: debug palette command
			return ok(`logged data url (${blob.size} bytes)`);
		}
		const name = `forge-${Date.now()}.png`; // non-deterministic-ok: debug palette command
		const downloaded = trigger_download(blob, name);
		if (!downloaded) return err({ kind: "runtime", message: "download not available (no document); use --console" });
		return ok(`downloaded ${name} (${blob.size} bytes)`);
	},
});

const materialise_resources = (res: Resources): Record<string, unknown> => {
	const out: Record<string, unknown> = {};
	const wi = (res as unknown as { [k: symbol]: unknown }) as Record<string, never>;
	void wi;
	const internal_map = (res as unknown as { __dump__?: () => Record<string, unknown> }).__dump__;
	if (typeof internal_map === "function") return internal_map();
	return out;
};

const dump_state_cmd = (deps: DebugSurfaceDeps): Command<readonly []> => ({
	name: "dump-state",
	desc: "log world entity count + resources + time + rng state to console as JSON",
	args: empty_args,
	run: () => {
		const wi = deps.world[internal];
		const stores = wi.stores();
		const entity_ids = new Set<number>();
		for (const store of stores.values()) {
			for (const id of store.keys()) entity_ids.add(id);
		}
		const components: Record<string, number> = {};
		const wi_with_name = (sym: symbol): string => {
			const desc = sym.description ?? "<unknown>";
			return desc.replace(/^forge\.component:/, "");
		};
		for (const [sym, store] of stores) {
			components[wi_with_name(sym)] = store.size;
		}
		const dump = {
			entities: entity_ids.size,
			components,
			resources: materialise_resources(deps.res),
			time: { tick: deps.time.tick, scale: deps.time.scale, fixed_dt: deps.time.fixed_dt },
		};
		const log = (globalThis as { console?: { log?: (...a: unknown[]) => void } }).console?.log;
		const json = JSON.stringify(dump, null, 2);
		if (log) log("[forge:dump-state]", json); // non-deterministic-ok: debug palette command
		return ok(json);
	},
});

export const make_debug_surface = (deps: DebugSurfaceDeps, opts: ResolvedDebugOpts): DebugSurface => {
	if (!opts.enabled) return { dispose: () => {} };

	const screenshot = screenshot_cmd(deps);
	const dump_state = dump_state_cmd(deps);
	deps.palette.register(screenshot);
	deps.palette.register(dump_state);

	const global = (globalThis as { __forge?: ForgeGlobal });
	if (opts.global) {
		global.__forge = {
			world: deps.world,
			res: deps.res,
			schedule: deps.schedule,
			time: deps.time,
			rng: deps.rng,
			palette: deps.palette,
			screenshot: deps.screenshot,
		};
	}

	return {
		dispose: () => {
			deps.palette.unregister("screenshot");
			deps.palette.unregister("dump-state");
			if (opts.global && global.__forge) delete global.__forge;
		},
	};
};
