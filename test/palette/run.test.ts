import { describe, expect, test } from "bun:test";
import { ok, err } from "@f0rbit/corpus";
import { z } from "zod";
import { palette } from "../../src/index.ts";
import { make_ctx } from "../helpers/ctx.ts";

describe("palette.run — programmatic driver", () => {
	test("resolves to the result string on success (happy path)", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		p.register({
			name: "dump-state",
			args: z.tuple([]),
			run: () => ok("entities: 0"),
		});
		const out = await p.run("dump-state");
		expect(out).toBe("entities: 0");
	});

	test("formats unknown_command errors", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		const out = await p.run("nonexistent");
		expect(out).toBe("unknown: nonexistent");
	});

	test("formats parse errors", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		const out = await p.run("");
		expect(out.startsWith("parse:")).toBe(true);
	});

	test("formats validation errors", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		p.register({
			name: "add",
			args: z.tuple([z.number(), z.number()]),
			run: ([a, b]) => ok(`${a + b}`),
		});
		const out = await p.run("add 1 nope");
		expect(out.startsWith("args:")).toBe(true);
	});

	test("formats runtime errors", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		p.register({
			name: "boom",
			args: z.tuple([]),
			run: () => err({ kind: "runtime", message: "kaboom" }),
		});
		const out = await p.run("boom");
		expect(out).toBe("error: kaboom");
	});

	test("returns error string when bind_ctx was never called", async () => {
		const p = palette();
		p.register({ name: "x", args: z.tuple([]), run: () => ok("ok") });
		const out = await p.run("x");
		expect(out.startsWith("error: palette has no ctx bound")).toBe(true);
	});

	test("works whether the palette UI is open or closed", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		p.register({ name: "ping", args: z.tuple([]), run: () => ok("pong") });
		expect(p.open()).toBe(false);
		expect(await p.run("ping")).toBe("pong");
		p.toggle();
		expect(p.open()).toBe(true);
		expect(await p.run("ping")).toBe("pong");
	});

	test("re-resolves ctx each call (provider is a getter, not a snapshot)", async () => {
		const p = palette();
		const ctxs = [make_ctx(), make_ctx()];
		let idx = 0;
		p.bind_ctx(() => {
			const c = ctxs[idx];
			idx += 1;
			return c!;
		});
		let captured: unknown = null;
		p.register({
			name: "capture",
			args: z.tuple([]),
			run: (_args, ctx) => {
				captured = ctx;
				return ok("ok");
			},
		});
		await p.run("capture");
		expect(captured).toBe(ctxs[0]!);
		await p.run("capture");
		expect(captured).toBe(ctxs[1]!);
	});

	test("appends to history just like exec does", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		p.register({ name: "noop", args: z.tuple([]), run: () => ok("ok") });
		await p.run("noop");
		await p.run("noop");
		expect(p.history()).toEqual(["noop", "noop"]);
	});

	test("async command runners are awaited", async () => {
		const p = palette();
		p.bind_ctx(() => make_ctx());
		p.register({
			name: "slow",
			args: z.tuple([]),
			run: async () => {
				await Promise.resolve();
				return ok("done");
			},
		});
		const out = await p.run("slow");
		expect(out).toBe("done");
	});
});
