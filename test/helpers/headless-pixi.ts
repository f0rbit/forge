import { DOMAdapter } from "pixi.js";

const make_lost_gl = (): WebGLRenderingContext => ({
	isContextLost: () => true,
	getExtension: () => null,
	getParameter: () => 0,
	getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
}) as unknown as WebGLRenderingContext;

const make_fake_2d = (): CanvasRenderingContext2D => ({
	imageSmoothingEnabled: true,
	webkitImageSmoothingEnabled: true,
	canvas: null,
	save: () => {},
	restore: () => {},
	setTransform: () => {},
	resetTransform: () => {},
	clearRect: () => {},
	fillRect: () => {},
	scale: () => {},
	translate: () => {},
	drawImage: () => {},
	getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
	putImageData: () => {},
	beginPath: () => {},
	closePath: () => {},
	fill: () => {},
	stroke: () => {},
}) as unknown as CanvasRenderingContext2D;

const make_fake_canvas = () => ({
	width: 0,
	height: 0,
	getContext: (kind: string) => {
		if (kind === "webgl" || kind === "webgl2") return make_lost_gl();
		if (kind === "2d") return make_fake_2d();
		return null;
	},
	addEventListener: () => {},
	removeEventListener: () => {},
});

const make_fake_element = () => {
	const el: Record<string, unknown> = {
		style: {},
		tagName: "DIV",
		children: [],
		appendChild: (c: unknown) => c,
		removeChild: (c: unknown) => c,
		setAttribute: () => {},
		removeAttribute: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		focus: () => {},
		blur: () => {},
		click: () => {},
		getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }),
	};
	return el;
};

let installed = false;

export const install_headless_pixi = (): void => {
	if (installed) return;
	installed = true;

	const g = globalThis as {
		document?: unknown;
		requestAnimationFrame?: unknown;
		cancelAnimationFrame?: unknown;
		matchMedia?: unknown;
	};
	if (!g.document) {
		g.document = {
			createElement: () => make_fake_element(),
			createElementNS: () => make_fake_element(),
			body: make_fake_element(),
			documentElement: make_fake_element(),
			addEventListener: () => {},
			removeEventListener: () => {},
		};
	}
	if (!g.requestAnimationFrame) g.requestAnimationFrame = (_cb: (t: number) => void) => 0;
	if (!g.cancelAnimationFrame) g.cancelAnimationFrame = () => {};
	if (!g.matchMedia) g.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });

	DOMAdapter.set({
		createCanvas: (w?: number, h?: number) => {
			const c = make_fake_canvas();
			c.width = w ?? 0;
			c.height = h ?? 0;
			return c as unknown as HTMLCanvasElement;
		},
		createImage: () => ({}) as unknown as HTMLImageElement,
		getCanvasRenderingContext2D: () => CanvasRenderingContext2D,
		getWebGLRenderingContext: () => (globalThis as unknown as { WebGLRenderingContext: typeof WebGLRenderingContext }).WebGLRenderingContext ?? (class {} as unknown as typeof WebGLRenderingContext),
		getNavigator: () => ({ userAgent: "node", gpu: null }),
		getBaseUrl: () => "http://localhost/",
		getFontFaceSet: () => null,
		fetch: (url, options) => fetch(url as RequestInfo, options),
		parseXML: () => ({}) as unknown as Document,
	});
};
