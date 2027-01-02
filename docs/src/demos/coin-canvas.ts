import { err, ok, type Result } from "@f0rbit/corpus";
import { Application, Graphics, GraphicsPath, Ticker } from "pixi.js";
import { scene, stage, type Canvas, type Token, type View } from "./coin-scrubber.ts";

export type CanvasError = { kind: "no_webgl" } | { kind: "canvas_failed"; cause: string };

// Asked separately, so a renderer that fails to download isn't reported as missing WebGL.
const hasWebgl = (): boolean => {
	const probe = document.createElement("canvas");
	const context = probe.getContext("webgl2") ?? probe.getContext("webgl");
	context?.getExtension("WEBGL_lose_context")?.loseContext();
	return context !== null;
};

type Paint = { color: number; alpha: number };

// PIXI can't parse oklch() or color-mix(), so the browser resolves each token and a 2D pixel reads it back.
const createPalette = (host: HTMLElement) => {
	const probe = document.createElement("canvas");
	probe.width = 1;
	probe.height = 1;
	const pixel = probe.getContext("2d", { willReadFrequently: true });
	return (token: Token): Paint => {
		host.style.color = `var(${token})`;
		if (!pixel) return { color: 0x808080, alpha: 1 };
		pixel.clearRect(0, 0, 1, 1);
		pixel.fillStyle = getComputedStyle(host).color;
		pixel.fillRect(0, 0, 1, 1);
		const [red = 0, green = 0, blue = 0, alpha = 0] = pixel.getImageData(0, 0, 1, 1).data;
		return { color: (red << 16) | (green << 8) | blue, alpha: alpha / 255 };
	};
};

const paint = (graphics: Graphics, view: View, palette: (token: Token) => Paint): void => {
	graphics.clear();
	for (const shape of scene(view)) {
		if ("d" in shape) graphics.path(new GraphicsPath(shape.d));
		else graphics.circle(shape.circle.x, shape.circle.y, shape.circle.r);
		if (shape.fill) graphics.fill(palette(shape.fill));
		if (shape.stroke) graphics.stroke({ ...palette(shape.stroke), width: shape.width ?? 1 });
	}
};

/** Draws views into `host`. It renders only when asked and never advances the game. */
export const create_canvas = async (host: HTMLElement, first: View): Promise<Result<Canvas, CanvasError>> => {
	if (!hasWebgl()) return err({ kind: "no_webgl" });
	// PIXI's housekeeping ticker would otherwise request a frame forever, even while the replay is paused.
	Ticker.system.autoStart = false;
	Ticker.system.stop();
	const app = new Application();
	const failure = await app
		.init({
			// WebGL only: PIXI would otherwise fall back to its canvas renderer and never report a failure.
			preference: ["webgl"],
			width: stage.width,
			height: stage.height,
			backgroundAlpha: 0,
			antialias: true,
			autoDensity: true,
			resolution: globalThis.devicePixelRatio || 1,
			autoStart: false,
			sharedTicker: false,
			eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
		})
		.then(
			() => null,
			(cause: unknown) => String(cause),
		);
	if (failure !== null) return err({ kind: "canvas_failed", cause: failure });

	const graphics = new Graphics();
	const palette = createPalette(host);
	let view = first;
	app.stage.addChild(graphics);
	host.appendChild(app.canvas);

	const render = (): void => {
		// Fractional sizes: `clientHeight` rounds, which would nudge the picture off the SVG still it replaces.
		const { width, height } = host.getBoundingClientRect();
		if (width === 0 || height === 0) return;
		const scale = Math.min(width / stage.width, height / stage.height);
		app.renderer.resize(Math.ceil(width), Math.ceil(height));
		graphics.scale.set(scale);
		graphics.position.set((width - stage.width * scale) / 2, (height - stage.height * scale) / 2);
		paint(graphics, view, palette);
		app.render();
	};

	const sizes = new ResizeObserver(render);
	const themes = new MutationObserver(render);
	const scheme = globalThis.matchMedia("(prefers-color-scheme: dark)");
	sizes.observe(host);
	themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
	scheme.addEventListener("change", render);
	render();

	return ok({
		draw: (next) => {
			view = next;
			render();
		},
		dispose: () => {
			sizes.disconnect();
			themes.disconnect();
			scheme.removeEventListener("change", render);
			// Destroying the renderer also loses its WebGL context.
			app.destroy({ removeView: true, releaseGlobalResources: true }, { children: true });
		},
	});
};
