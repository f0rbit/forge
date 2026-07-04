import { afterEach, describe, expect, test } from "bun:test";
import { is_dev, resolve_dev_mode, type DevSignals } from "../../src/debug/index.ts";

const signals = (over?: Partial<DevSignals>): DevSignals => ({
	define: undefined,
	node_env: undefined,
	hostname: undefined,
	search: undefined,
	...over,
});

type Case = { name: string; over: Partial<DevSignals>; expected: boolean };

const cases: readonly Case[] = [
	{ name: "no signals → false (safe default)", over: {}, expected: false },
	{ name: "deployed page (github.io, no define, no node_env, empty search) → false", over: { hostname: "f0rbit.github.io", search: "" }, expected: false },
	{ name: "deployed page + ?debug=1 → true", over: { hostname: "f0rbit.github.io", search: "?debug=1" }, expected: true },
	{ name: "localhost → true", over: { hostname: "localhost" }, expected: true },
	{ name: "127.0.0.1 → true", over: { hostname: "127.0.0.1" }, expected: true },
	{ name: "[::1] → true", over: { hostname: "[::1]" }, expected: true },
	{ name: "localhost + ?debug=0 → false (explicit off beats heuristic)", over: { hostname: "localhost", search: "?debug=0" }, expected: false },
	{ name: "?debug=1 beats define false", over: { search: "?debug=1", define: false }, expected: true },
	{ name: "?debug=0 beats define true", over: { search: "?debug=0", define: true }, expected: false },
	{ name: "define true beats node_env production", over: { define: true, node_env: "production" }, expected: true },
	{ name: "define false beats node_env development", over: { define: false, node_env: "development" }, expected: false },
	{ name: "define false beats localhost", over: { define: false, hostname: "localhost" }, expected: false },
	{ name: "node_env development → true", over: { node_env: "development" }, expected: true },
	{ name: "node_env production → false", over: { node_env: "production" }, expected: false },
	{ name: "node_env test falls through → false", over: { node_env: "test" }, expected: false },
	{ name: "node_env production + localhost → true (hostname rung still applies)", over: { node_env: "production", hostname: "localhost" }, expected: true },
	{ name: "unrecognised ?debug value falls through (deployed) → false", over: { hostname: "f0rbit.github.io", search: "?debug=true" }, expected: false },
	{ name: "unrecognised ?debug value falls through (localhost) → true", over: { hostname: "localhost", search: "?debug=yes" }, expected: true },
	{ name: "search without leading ? parses", over: { search: "debug=1" }, expected: true },
	{ name: "?debug=1 among other params", over: { hostname: "f0rbit.github.io", search: "?seed=42&debug=1&x=y" }, expected: true },
	{ name: "non-local hostname alone → false", over: { hostname: "example.com" }, expected: false },
];

describe("resolve_dev_mode — precedence matrix", () => {
	for (const c of cases) {
		test(c.name, () => {
			expect(resolve_dev_mode(signals(c.over))).toBe(c.expected);
		});
	}
});

describe("is_dev — browser-signal gathering", () => {
	const g = globalThis as { __DEV__?: unknown };
	const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
	const orig_node_env = env?.NODE_ENV;

	afterEach(() => {
		delete g.__DEV__;
		if (!env) return;
		if (orig_node_env === undefined) delete env.NODE_ENV;
		else env.NODE_ENV = orig_node_env;
	});

	test("test env (NODE_ENV=test, no location) → false without throwing", () => {
		if (env) env.NODE_ENV = "test";
		expect(is_dev()).toBe(false);
	});

	test("__DEV__ = true is picked up", () => {
		g.__DEV__ = true;
		expect(is_dev()).toBe(true);
	});

	test("__DEV__ = false wins over NODE_ENV=development", () => {
		g.__DEV__ = false;
		if (env) env.NODE_ENV = "development";
		expect(is_dev()).toBe(false);
	});

	test("non-boolean __DEV__ is ignored", () => {
		g.__DEV__ = "true";
		if (env) env.NODE_ENV = "test";
		expect(is_dev()).toBe(false);
	});

	test("NODE_ENV=development is picked up", () => {
		if (env) env.NODE_ENV = "development";
		expect(is_dev()).toBe(true);
	});
});
