import type { ActionEvent, ReplayDoc, Snapshot } from "@f0rbit/forge";
import type { Result } from "@f0rbit/corpus";

// Nothing here may import the game or PIXI at runtime: this module is part of the first paint.

export const last_tick = 200;

/** While playing, the state readout moves in steps this long, so a tree built from it isn't rebuilt every frame. */
const readout_every = 60;

type Point = { x: number; y: number };

export type View = { tick: number; score: number; player: Point; coins: readonly number[] };

/** Tick 0, drawn before the game is loaded. A test holds it to the simulation. */
export const start_view: View = { tick: 0, score: 0, player: { x: 40, y: 90 }, coins: [120, 160, 200, 240, 280] };

export const view_from_snapshot = (snapshot: Snapshot): View => {
	const tagged = (tag: string) => snapshot.entities.filter((entity) => tag in entity.components).map((entity) => entity.components.pos as Point);
	const score = snapshot.resources["coin.score"] as { value: number } | undefined;
	return {
		tick: snapshot.meta.tick,
		score: score?.value ?? 0,
		player: tagged("player").at(0) ?? start_view.player,
		coins: tagged("coin").map((coin) => coin.x),
	};
};

export const events_of = (doc: ReplayDoc): readonly ActionEvent[] => doc.frames.flatMap((frame) => frame.events);

export const last_event = (events: readonly ActionEvent[], tick: number): ActionEvent | undefined =>
	events.filter((event) => event.tick <= tick).at(-1);

const axis_value = (event: ActionEvent | undefined): number => (event?.kind === "axis" ? event.value : 0);

export const jumps = (events: readonly ActionEvent[]) =>
	events.map((event) => ({ tick: event.tick, label: `${event.tick} · ${axis_value(event) === 0 ? "stop" : "move"}` }));

export const input_lines = (events: readonly ActionEvent[]): string =>
	events.map((event) => `${String(event.tick).padStart(3)}   ${event.kind}   ${event.action} = ${axis_value(event)}`).join("\n");

const round = (value: number): number => Math.round(value * 100) / 100;

export const state_of = (view: View, events: readonly ActionEvent[]) => ({
	tick: view.tick,
	score: view.score,
	player: { x: round(view.player.x), y: round(view.player.y) },
	coins_left: view.coins.length,
	input: { "move.x": axis_value(last_event(events, view.tick)) },
});

export type Token = "--border-card" | "--fg-subtle" | "--chart-1" | "--chart-3" | "--warning-fg" | "--bg";

type Outline = { d: string } | { circle: { x: number; y: number; r: number } };

export type Shape = Outline & { fill?: Token; stroke?: Token; width?: number };

export const stage = { width: 320, height: 116 } as const;

const ground = 87;

const trail = (from: number, to: number): string =>
	Array.from({ length: Math.max(0, Math.ceil((to - from) / 7)) }, (_, index) => from + index * 7)
		.map((x) => `M${round(x)} 76h${round(Math.min(3, to - x))}`)
		.join("");

const coin = (x: number): readonly Shape[] => [
	{ circle: { x, y: 72, r: 7 }, fill: "--chart-3", stroke: "--warning-fg" },
	{ d: `M${x} 68v8`, stroke: "--warning-fg" },
];

/** The picture of one tick, in stage units. The SVG still and the PIXI canvas both draw exactly this. */
export const scene = (view: View): readonly Shape[] => {
	const x = round(view.player.x);
	const walked: readonly Shape[] = x > start_view.player.x ? [{ d: trail(start_view.player.x, x), stroke: "--chart-1" }] : [];
	return [
		{ d: `M12 ${ground}H308v5H12Z`, fill: "--border-card" },
		{ d: "M18 96v4M88 96v4M158 96v4M228 96v4M298 96v4", stroke: "--fg-subtle" },
		...walked,
		...view.coins.flatMap(coin),
		{ d: `M${round(x - 9)} ${ground}v-18h4v-5h10v5h4v18h-6v-4h-6v4Z`, fill: "--chart-1" },
		{ d: `M${round(x + 4)} 72v4`, stroke: "--bg", width: 3 },
	];
};

export type Canvas = { draw: (view: View) => void; dispose: () => void };

export type Loaded = {
	replay: { seek: (tick: number) => Result<Snapshot, unknown> };
	/** `null` when WebGL is unavailable. */
	canvas: Canvas | null;
};

export type PlayerDeps = {
	load: () => Promise<Result<Loaded, unknown>>;
	frames: { request: (frame: (now: number) => void) => number; cancel: (id: number) => void };
	tick_ms: number;
	on_change: (state: PlayerState) => void;
};

export type PlayerState = {
	/** `failed` is final: browsers cache a failed dynamic import, so only a page reload can try again. */
	status: "idle" | "loading" | "ready" | "failed";
	/** The tick asked for. `view` catches up once the game is loaded. */
	tick: number;
	playing: boolean;
	gpu: boolean;
	view: View;
	readout: View;
};

export const initial_state: PlayerState = {
	status: "idle",
	tick: 0,
	playing: false,
	gpu: true,
	view: start_view,
	readout: start_view,
};

export const create_player = (deps: PlayerDeps) => {
	let state = initial_state;
	let loaded: Loaded | null = null;
	let frame: number | null = null;
	let disposed = false;

	const set = (patch: Partial<PlayerState>): void => {
		state = { ...state, ...patch };
		deps.on_change(state);
	};

	const halt = (): void => {
		if (frame !== null) deps.frames.cancel(frame);
		frame = null;
	};

	const release = (): void => {
		halt();
		loaded?.canvas?.dispose();
		loaded = null;
	};

	const fail = (): void => {
		release();
		set({ status: "failed", playing: false });
	};

	const draw = (tick: number, playing: boolean): boolean => {
		if (!loaded) return false;
		const sought = loaded.replay.seek(tick);
		if (!sought.ok) {
			fail();
			return false;
		}
		const view = view_from_snapshot(sought.value);
		const held = playing && Math.abs(view.tick - state.readout.tick) < readout_every;
		loaded.canvas?.draw(view);
		set({ tick, playing, view, readout: held ? state.readout : view });
		return true;
	};

	const run = (from: number): void => {
		let started: number | null = null;
		const next = (now: number): void => {
			started ??= now;
			const tick = Math.min(last_tick, from + Math.floor((now - started) / deps.tick_ms));
			if (tick !== state.tick && !draw(tick, tick < last_tick)) return;
			frame = tick < last_tick ? deps.frames.request(next) : null;
		};
		frame = deps.frames.request(next);
	};

	const start = (): void => {
		const from = state.tick === last_tick ? 0 : state.tick;
		if (draw(from, true)) run(from);
	};

	const activate = (): void => {
		if (disposed || state.status !== "idle") return;
		set({ status: "loading" });
		void deps.load().then((result) => {
			if (disposed) {
				if (result.ok) result.value.canvas?.dispose();
				return;
			}
			if (!result.ok) return fail();
			loaded = result.value;
			set({ status: "ready", gpu: loaded.canvas !== null });
			if (state.playing) start();
			else draw(state.tick, false);
		});
	};

	const seek = (to: number): void => {
		const tick = Math.max(0, Math.min(last_tick, Math.round(to)));
		if (state.status === "failed") return;
		halt();
		if (loaded) {
			draw(tick, false);
			return;
		}
		set({ tick, playing: false });
		activate();
	};

	const pause = (): void => {
		if (!state.playing) return;
		halt();
		if (loaded) draw(state.tick, false);
		else set({ playing: false });
	};

	const toggle = (): void => {
		if (state.playing) return pause();
		if (loaded) return start();
		if (state.status !== "idle") return;
		set({ playing: true });
		activate();
	};

	return {
		seek,
		pause,
		toggle,
		step: () => seek(state.tick + 1),
		dispose: () => {
			disposed = true;
			release();
		},
	};
};
