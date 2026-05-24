import { afterEach, describe, expect, test } from "bun:test";
import { install_headless_pixi } from "../helpers/headless-pixi.ts";
import { boot } from "../../src/pixi/index.ts";

install_headless_pixi();

const cleanup_global = () => {
	delete (globalThis as Record<string, unknown>).__forge;
};

describe("boot({ debug }) — global gate", () => {
	afterEach(cleanup_global);

	test("debug: false (default) — pre-boot, __forge is undefined", () => {
		expect((globalThis as Record<string, unknown>).__forge).toBeUndefined();
	});

	test("debug: true — boots, sets __forge, screenshot present on App", async () => {
		const mount = {
			appendChild: (c: unknown) => c,
			style: {},
		} as unknown as HTMLElement;
		const r = await boot({ mount, debug: true });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		const forge = (globalThis as Record<string, unknown>).__forge as Record<string, unknown> | undefined;
		expect(forge).toBeDefined();
		expect(forge?.world).toBe(r.value.world);
		expect(forge?.palette).toBe(r.value.palette);
		expect(typeof r.value.screenshot).toBe("function");
		expect(r.value.palette.get("screenshot")).toBeDefined();
		expect(r.value.palette.get("dump-state")).toBeDefined();
		r.value.dispose();
		expect((globalThis as Record<string, unknown>).__forge).toBeUndefined();
	});

	test("debug: false on a real boot — no __forge, no /screenshot or /dump-state commands", async () => {
		const mount = {
			appendChild: (c: unknown) => c,
			style: {},
		} as unknown as HTMLElement;
		const r = await boot({ mount });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect((globalThis as Record<string, unknown>).__forge).toBeUndefined();
		expect(r.value.palette.get("screenshot")).toBeUndefined();
		expect(r.value.palette.get("dump-state")).toBeUndefined();
		// screenshot still always present on App (production no-op contract)
		const blob = await r.value.screenshot();
		expect(blob.type).toBe("image/png");
		expect(blob.size).toBe(0);
		r.value.dispose();
	});

	test("debug: { global: false } — palette commands register but __forge stays unset", async () => {
		const mount = {
			appendChild: (c: unknown) => c,
			style: {},
		} as unknown as HTMLElement;
		const r = await boot({ mount, debug: { global: false } });
		expect(r.ok).toBe(true);
		if (!r.ok) return;
		expect((globalThis as Record<string, unknown>).__forge).toBeUndefined();
		expect(r.value.palette.get("screenshot")).toBeDefined();
		expect(r.value.palette.get("dump-state")).toBeDefined();
		r.value.dispose();
	});
});
