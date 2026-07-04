export type DevSignals = {
	define: boolean | undefined;
	node_env: string | undefined;
	hostname: string | undefined;
	search: string | undefined;
};

const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Pure dev/prod policy resolver — the single source of truth for every dev
 * gate in forge (debug surface, dev warnings, fps meter). First match wins:
 * `?debug=1|0` > `__DEV__` define > `NODE_ENV === "development"` > localhost > off.
 */
export const resolve_dev_mode = (s: DevSignals): boolean => {
	const param = s.search === undefined ? null : new URLSearchParams(s.search).get("debug");
	if (param === "1") return true;
	if (param === "0") return false;
	if (s.define !== undefined) return s.define;
	if (s.node_env === "development") return true;
	if (s.hostname !== undefined && LOCAL_HOSTNAMES.has(s.hostname)) return true;
	return false;
};

const gather_signals = (): DevSignals => {
	const g = globalThis as {
		__DEV__?: unknown;
		process?: { env?: Record<string, string | undefined> };
		location?: { hostname?: unknown; search?: unknown };
	};
	const define = g.__DEV__;
	const node_env = g.process?.env?.NODE_ENV;
	const hostname = g.location?.hostname;
	const search = g.location?.search;
	return {
		define: typeof define === "boolean" ? define : undefined,
		node_env: typeof node_env === "string" ? node_env : undefined,
		hostname: typeof hostname === "string" ? hostname : undefined,
		search: typeof search === "string" ? search : undefined,
	};
};

/**
 * Detects whether the current environment is a dev context by gathering
 * browser/bundler signals and feeding them to `resolve_dev_mode`. Deployed
 * pages default to `false`; append `?debug=1` to opt in live.
 * Typical usage: `boot({ debug: is_dev() })`.
 */
export const is_dev = (): boolean => resolve_dev_mode(gather_signals());
