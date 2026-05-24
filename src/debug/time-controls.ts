import { ok, err } from "@f0rbit/corpus";
import { z } from "zod";
import { resource, type ResKey } from "../resources.ts";
import type { Resources } from "../resources.ts";
import type { Command } from "../palette/types.ts";

export type DebugPause = { value: boolean };
export type Slowmo = { factor: number };

export const debug_pause_r: ResKey<DebugPause> = resource<DebugPause>("forge.debug.pause");
export const slowmo_r: ResKey<Slowmo> = resource<Slowmo>("forge.debug.slowmo");

const empty_args = z.tuple([]);
const step_args = z.union([z.tuple([]), z.tuple([z.number().int().positive()])]);
const factor_args = z.tuple([z.number().nonnegative()]);

type StepArgs = z.infer<typeof step_args>;
type FactorArgs = z.infer<typeof factor_args>;

export type TimeControlsDeps = {
	res: Resources;
	tick_once: (fixed_dt: number) => void;
	fixed_dt: () => number;
};

const get_pause = (res: Resources): DebugPause => {
	const cur = res.get(debug_pause_r);
	if (cur.ok) return cur.value;
	const fresh = { value: false };
	res.set(debug_pause_r, fresh);
	return fresh;
};

const get_slowmo = (res: Resources): Slowmo => {
	const cur = res.get(slowmo_r);
	if (cur.ok) return cur.value;
	const fresh = { factor: 1 };
	res.set(slowmo_r, fresh);
	return fresh;
};

const pause_cmd = (deps: TimeControlsDeps): Command<readonly []> => ({
	name: "pause",
	desc: "pause simulation (App.tick skips time.advance while paused)",
	args: empty_args,
	run: () => {
		get_pause(deps.res).value = true;
		return ok("paused");
	},
});

const resume_cmd = (deps: TimeControlsDeps): Command<readonly []> => ({
	name: "resume",
	desc: "resume simulation; clears pause and slowmo back to factor=1",
	args: empty_args,
	run: () => {
		get_pause(deps.res).value = false;
		get_slowmo(deps.res).factor = 1;
		return ok("resumed");
	},
});

const step_cmd = (deps: TimeControlsDeps): Command<StepArgs> => ({
	name: "step",
	desc: "while paused, advance N gameplay ticks atomically (default N=1)",
	args: step_args,
	run: args => {
		const n = args.length === 0 ? 1 : args[0];
		const pause = get_pause(deps.res);
		if (!pause.value) return err({ kind: "runtime", message: "step requires paused state — run /pause first" });
		const fixed_dt = deps.fixed_dt();
		pause.value = false;
		for (let i = 0; i < n; i++) deps.tick_once(fixed_dt);
		pause.value = true;
		return ok(`stepped ${n} tick${n === 1 ? "" : "s"}`);
	},
});

const slowmo_cmd = (deps: TimeControlsDeps): Command<FactorArgs> => ({
	name: "slowmo",
	desc: "scale real_dt by <factor> (1 = normal, 0.1 = 10%, 0 = effective pause)",
	args: factor_args,
	run: ([factor]) => {
		get_slowmo(deps.res).factor = factor;
		return ok(`slowmo factor=${factor}`);
	},
});

const normal_cmd = (deps: TimeControlsDeps): Command<readonly []> => ({
	name: "normal",
	desc: "reset slowmo factor to 1 and clear pause",
	args: empty_args,
	run: () => {
		get_pause(deps.res).value = false;
		get_slowmo(deps.res).factor = 1;
		return ok("normal");
	},
});

export type TimeControls = {
	dispose: () => void;
	is_paused: () => boolean;
	slowmo_factor: () => number;
};

export const time_controls_cmds = (deps: TimeControlsDeps): readonly Command<any>[] => [
	pause_cmd(deps),
	resume_cmd(deps),
	step_cmd(deps),
	slowmo_cmd(deps),
	normal_cmd(deps),
];

export const make_time_controls = (
	deps: TimeControlsDeps,
	register: (cmd: Command<any>) => void,
	unregister: (name: string) => boolean,
): TimeControls => {
	get_pause(deps.res);
	get_slowmo(deps.res);
	const cmds = time_controls_cmds(deps);
	for (const c of cmds) register(c);
	return {
		dispose: () => {
			for (const c of cmds) unregister(c.name);
		},
		is_paused: () => get_pause(deps.res).value,
		slowmo_factor: () => get_slowmo(deps.res).factor,
	};
};
