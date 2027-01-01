import type { ReplayDoc } from "@f0rbit/forge";
import { err, ok } from "@f0rbit/corpus";
import { Banner, Button, IconArrowRight, JsonTree, Slider } from "@f0rbit/ui";
import { createMemo, createSignal, flush, For, onSettled, Show } from "solid-js";
import recording from "coin-collector/replays/win.replay.json";
import {
	create_player,
	events_of,
	initial_state,
	input_lines,
	jumps,
	last_event,
	last_tick,
	scene,
	stage,
	start_view,
	state_of,
	type Shape,
} from "../demos/coin-scrubber.ts";
import "./replay-scrubber.css";

export type ReplayScrubberProps = { variant?: "full" } | { variant: "hero"; href: string };

const doc = recording as ReplayDoc;
const events = events_of(doc);
const still = scene(start_view);

const token = (name: string | undefined): string => (name ? `var(${name})` : "none");

const Outline = (props: { shape: Shape }) => {
	const look = () => ({ fill: token(props.shape.fill), stroke: token(props.shape.stroke), "stroke-width": `${props.shape.width ?? 1}` });
	const shape = props.shape;
	if ("d" in shape) return <path d={shape.d} style={look()} />;
	return <circle cx={shape.circle.x} cy={shape.circle.y} r={shape.circle.r} style={look()} />;
};

export default function ReplayScrubber(props: ReplayScrubberProps) {
	let root: HTMLElement | undefined;
	let host: HTMLDivElement | undefined;
	let controls: HTMLDivElement | undefined;
	let reload: HTMLButtonElement | undefined;
	const [state, setState] = createSignal(initial_state);

	const load = () =>
		Promise.all([import("../demos/coin-replay.ts"), import("../demos/coin-canvas.ts")]).then(
			async ([game, canvas]) => {
				const opened = game.create_replay(doc);
				if (!opened.ok) return err(opened.error.kind);
				const drawn = await canvas.create_canvas(host!, start_view);
				if (!drawn.ok && drawn.error.kind === "canvas_failed") return err(drawn.error.kind);
				return ok({ replay: opened.value, canvas: drawn.ok ? drawn.value : null });
			},
			(cause: unknown) => err(String(cause)),
		);

	const player = create_player({
		load,
		frames: {
			request: (frame) => globalThis.requestAnimationFrame(frame),
			cancel: (id) => globalThis.cancelAnimationFrame(id),
		},
		tick_ms: doc.fixed_dt * 1000,
		on_change: (next) => {
			// The controls leave when loading fails, so focus moves to the button that replaces them.
			const orphaned = next.status === "failed" && controls?.contains(document.activeElement);
			setState(next);
			if (!orphaned) return;
			flush();
			reload?.focus();
		},
	});

	onSettled(() => {
		const offscreen = new IntersectionObserver((entries) => {
			if (entries.at(-1)?.isIntersecting === false) player.pause();
		});
		const hidden = () => {
			if (document.hidden) player.pause();
		};
		const motion = globalThis.matchMedia("(prefers-reduced-motion: reduce)");
		offscreen.observe(root!);
		// Going back can restore the thumb to where it was, over a replay that has started again.
		const sync = () => {
			const slider = root!.querySelector<HTMLInputElement>("input[type=range]");
			if (slider) slider.value = `${state().tick}`;
		};
		sync();
		globalThis.addEventListener("pageshow", sync);
		document.addEventListener("visibilitychange", hidden);
		motion.addEventListener("change", player.pause);
		return () => {
			offscreen.disconnect();
			document.removeEventListener("visibilitychange", hidden);
			motion.removeEventListener("change", player.pause);
			globalThis.removeEventListener("pageshow", sync);
			player.dispose();
		};
	});

	const hero = () => props.variant === "hero";
	const busy = () => state().status === "loading";
	const drawn = () => state().status === "ready" && state().gpu;
	const event = createMemo(() => last_event(events, state().tick));
	const readout = createMemo(() => state().readout);
	const json = createMemo(() => state_of(readout(), events));
	const playLabel = () => {
		if (busy()) return "Loading…";
		if (state().playing) return "Pause";
		return state().tick === last_tick ? "Replay" : "Play";
	};

	return (
		<section ref={(el) => (root = el)} class={["fr-tool", "not-content", { "fr-hero": hero() }]} aria-label="coin-collector replay">
			<div class="fr-head">
				<div class="fr-line">
					<h3 class="fr-title">coin-collector</h3>
					<small class="fr-note">Recorded inputs</small>
				</div>
				<Show when={props.variant === "hero" && props.href}>
					{(href) => (
						<a class="fr-link" href={href()}>
							Replay format
							<IconArrowRight size="1em" />
						</a>
					)}
				</Show>
			</div>
			<Show when={!state().gpu}>
				<Banner tone="warning" size="compact" role="status">
					WebGL unavailable. Scrub the replay to inspect the state and recorded input.
				</Banner>
			</Show>
			<Show when={state().status === "failed"}>
				<Banner
					tone="error"
					size="compact"
					actions={
						<Button ref={(el: HTMLButtonElement) => (reload = el)} variant="secondary" size="sm" onClick={() => globalThis.location.reload()}>
							Reload page
						</Button>
					}
				>
					Couldn’t load the replay. Reload the page, or open it in a new tab if it still fails.{" "}
					<Show when={!hero()}>
						<a href="#file-format">File format</a>
					</Show>
				</Banner>
			</Show>
			<div class="fr-pair">
				<div class="fr-pile">
					<div class="fr-stage" hidden={!state().gpu}>
						<div class="fr-canvas" ref={(el) => (host = el)} aria-hidden="true" />
						<svg class="fr-scene" viewBox={`0 0 ${stage.width} ${stage.height}`} role="img" aria-label={`Coin collector, tick ${state().view.tick}`}>
							<Show when={!drawn()}>
								<For each={still}>{(shape) => <Outline shape={shape} />}</For>
							</Show>
							<text class="fr-label" x="12" y="20">
								{`Tick ${state().view.tick} · score ${state().view.score}`}
							</text>
						</svg>
						<p class="fr-status" role="status">
							{busy() ? "Loading coin-collector…" : ""}
						</p>
					</div>
					<Show when={!state().gpu}>
						{/* ui 1.5.0: add `wrap` */}
						<JsonTree class="fr-tree" label="Simulation state" rootName="Simulation state" value={json()} defaultExpandDepth={2} copy={false} />
					</Show>
					<div class="fr-controls" ref={(el) => (controls = el)} hidden={state().status === "failed"}>
						<Slider label="Simulation tick" min={0} max={last_tick} value={state().tick} formatValue={(tick) => `${tick} / ${last_tick}`} onChange={player.seek} />
						<div class="fr-line">
							<Button class="fr-play" variant="secondary" size="sm" aria-busy={busy() ? "true" : undefined} onClick={player.toggle}>
								{playLabel()}
							</Button>
							<Button class="fr-step" variant="secondary" size="sm" aria-busy={busy() ? "true" : undefined} onClick={player.step}>
								{busy() ? "Loading…" : "Step +1"}
							</Button>
							{jumps(events).map((jump) => (
								<Button variant="ghost" size="sm" onClick={() => player.seek(jump.tick)}>
									{jump.label}
								</Button>
							))}
							<Button variant="ghost" size="sm" onClick={() => player.seek(0)}>
								Reset
							</Button>
						</div>
					</div>
				</div>
				<div class="fr-pile">
					<Show
						when={event()}
						fallback={
							<div class="fr-pile">
								<b>Last recorded event</b>
								<p class="fr-none">No input yet. Movement starts at tick 1 and stops at tick 175.</p>
								<pre class={{ "fr-noscript": hero() }}>
									<code>{"tick: 0   score: 0"}</code>
								</pre>
							</div>
						}
					>
						{(last) => (
							// ui 1.5.0: add `wrap`
							<JsonTree class="fr-tree" label="Last recorded event" rootName={`Last recorded event · ${last().tick}`} value={last()} copy={false} />
						)}
					</Show>
					<details class={["fr-inputs", { "fr-noscript": hero() }]}>
						<summary>Recorded inputs</summary>
						<pre>
							<code>{input_lines(events)}</code>
						</pre>
					</details>
				</div>
			</div>
			<p class="fr-note fr-noscript">Static example. Enable JavaScript to explore it.</p>
		</section>
	);
}
