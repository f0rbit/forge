import { ok, err, type Result } from "@f0rbit/corpus";
import type { EngineError } from "./errors.ts";
import { is_dev } from "./debug/dev-mode.ts";

export type Id = number & { readonly __id: unique symbol };

export type Component<T> = { readonly key: symbol; readonly name: string; readonly __t?: T };

export const component = <T>(name: string): Component<T> => ({ key: Symbol.for(`forge.component:${name}`), name });

export type ComponentTuple<C extends readonly Component<any>[]> = {
	[K in keyof C]: C[K] extends Component<infer T> ? T : never;
};

/**
 * Filters marker components (`Component<true>`) out of a tuple type.
 * `query` uses this to elide marker slots from the yielded tuple — markers
 * filter the result set but never appear as `true` slots in the output.
 *
 * Example: `DataComponents<[Component<Pos>, Component<true>, Component<Dir>]>`
 *   evaluates to `[Component<Pos>, Component<Dir>]`.
 */
export type DataComponents<C extends readonly Component<any>[]> = C extends readonly []
	? readonly []
	: C extends readonly [infer Head, ...infer Tail extends readonly Component<any>[]]
		? Head extends Component<true>
			? DataComponents<Tail>
			: Head extends Component<any>
				? readonly [Head, ...DataComponents<Tail>]
				: DataComponents<Tail>
		: C;

type SpawnTuple = readonly [Component<any>, any];
type SpawnArgs = readonly SpawnTuple[];

export type SpawnFactory = (i: number) => SpawnArgs;

export type QueryOpts = {
	without?: readonly Component<any>[];
};

/**
 * Returns a live view over component stores. The view is current
 * as of iteration time — mutating the keyset (despawn / remove / spawn /
 * set on a new entity) during iteration may invalidate the iterator.
 * In-place updates via `set()` on an entity already in the store are safe.
 * Snapshot via `.collect()` before structural mutation.
 *
 * Marker components (`Component<true>`) filter the result set but are
 * elided from the yielded tuple — `query([pos_c, player_c])` yields
 * `[Id, Pos]`, not `[Id, Pos, true]`.
 *
 * Example:
 *   for (const [e, p, v] of world.query([pos_c, vel_c]).collect()) {
 *     world.despawn(e);  // safe: collect() captured the snapshot
 *   }
 *
 * In dev mode (`world({ dev: true })`, or `is_dev()` resolving true — see
 * `resolve_dev_mode` in `@f0rbit/forge/debug`), mid-iteration keyset mutation
 * triggers a `console.warn` pointing back to `.collect()`. Production builds
 * skip the check.
 */
export type Query<C extends readonly Component<any>[]> = {
	each: (fn: (id: Id, ...data: ComponentTuple<DataComponents<C>>) => void) => void;
	collect: () => Array<readonly [Id, ...ComponentTuple<DataComponents<C>>]>;
	[Symbol.iterator]: () => Iterator<readonly [Id, ...ComponentTuple<DataComponents<C>>]>;
};

export const internal = Symbol.for("forge.world.internal");

export type WorldInternal = {
	components_of: (id: Id) => readonly Component<any>[];
	stores: () => ReadonlyMap<symbol, ReadonlyMap<Id, unknown>>;
	clear: () => void;
	/**
	 * Spawns an entity with a specific id. Used by `snapshot.restore` to
	 * preserve ids across snapshot round-trips. Not part of the public surface
	 * — direct use risks id collisions with `world.spawn`.
	 */
	spawn_at: (id: Id, ...components: SpawnArgs) => void;
};

export type World = {
	spawn: (...components: SpawnArgs) => Id;
	/**
	 * Bulk-spawns entities. Two forms:
	 *
	 * - `spawn_many(count, factory)` — calls `factory(i)` for `i` in `[0, count)`.
	 *   Best for repetitive cases where every entity has the same component shape.
	 * - `spawn_many(specs)` — spawns one entity per element of the spec array.
	 *   Best when you already have an array of inputs (no need to switch on `i`),
	 *   or when entities have differing component shapes.
	 *
	 * Both forms return ids in spawn order.
	 */
	spawn_many: {
		(count: number, factory: SpawnFactory): readonly Id[];
		(specs: readonly SpawnArgs[]): readonly Id[];
	};
	despawn: (id: Id) => Result<void, EngineError>;
	/**
	 * Bulk-despawns every entity that has ALL of the given marker components.
	 * Snapshots the matching id set before mutating, so it is safe to call
	 * during iteration of unrelated queries.
	 * Returns the number of entities despawned.
	 * Empty markers list is a no-op that returns 0.
	 */
	despawn_marked: (...markers: readonly Component<any>[]) => number;
	has: (id: Id, c: Component<any>) => boolean;
	get: <T>(id: Id, c: Component<T>) => Result<T, EngineError>;
	set: <T>(id: Id, c: Component<T>, data: T) => Result<void, EngineError>;
	remove: (id: Id, c: Component<any>) => Result<void, EngineError>;
	query: <C extends readonly Component<any>[]>(cs: C, opts?: QueryOpts) => Query<C>;
	count: () => number;
	/**
	 * Despawns every entity and clears all component stores.
	 * Useful for hard restarts (regenerate a level, reset to title screen).
	 * Resources are NOT cleared.
	 */
	clear: () => void;
	[internal]: WorldInternal;
};

export type WorldOpts = {
	dev?: boolean;
};

/**
 * Creates an empty ECS world — the entity/component store every system runs against.
 * Spawn is variadic over `[Component, value]` pairs: `w.spawn([pos_c, p], [vel_c, v])`
 * — do NOT wrap the pairs in an outer array (that silently spawns an empty entity).
 * `opts.dev` gates the mid-iteration mutation warning; defaults to `is_dev()`.
 */
export const world = (opts?: WorldOpts): World => {
	const DEV = opts?.dev ?? is_dev();
	const stores = new Map<symbol, Map<Id, unknown>>();
	const components_by_key = new Map<symbol, Component<any>>();
	const versions = new Map<symbol, number>();
	const entities = new Set<Id>();
	let next_id = 1;

	const bump = (key: symbol): void => {
		versions.set(key, (versions.get(key) ?? 0) + 1);
	};

	const version_of = (key: symbol): number => versions.get(key) ?? 0;

	const get_store = (c: Component<any>): Map<Id, unknown> => {
		const existing = stores.get(c.key);
		if (existing) return existing;
		const fresh = new Map<Id, unknown>();
		stores.set(c.key, fresh);
		components_by_key.set(c.key, c);
		versions.set(c.key, 0);
		return fresh;
	};

	const has = (id: Id, c: Component<any>): boolean => {
		const store = stores.get(c.key);
		return store ? store.has(id) : false;
	};

	const spawn = (...components: SpawnArgs): Id => {
		const id = next_id++ as Id;
		entities.add(id);
		for (const [c, data] of components) {
			get_store(c).set(id, data);
			bump(c.key);
		}
		return id;
	};

	const spawn_at = (id: Id, ...components: SpawnArgs): void => {
		entities.add(id);
		for (const [c, data] of components) {
			get_store(c).set(id, data);
			bump(c.key);
		}
		if ((id as unknown as number) >= next_id) next_id = (id as unknown as number) + 1;
	};

	function spawn_many(count: number, factory: SpawnFactory): readonly Id[];
	function spawn_many(specs: readonly SpawnArgs[]): readonly Id[];
	function spawn_many(arg0: number | readonly SpawnArgs[], factory?: SpawnFactory): readonly Id[] {
		if (Array.isArray(arg0)) {
			const specs = arg0;
			const ids: Id[] = new Array(specs.length);
			for (let i = 0; i < specs.length; i++) {
				ids[i] = spawn(...(specs[i] as SpawnArgs));
			}
			return ids;
		}
		const count = arg0 as number;
		if (!Number.isFinite(count) || count < 0 || !Number.isInteger(count)) {
			throw new Error(`[forge] world.spawn_many: 'count' must be a non-negative integer, got ${count}`); // non-deterministic-ok: programmer-error guard
		}
		const ids: Id[] = new Array(count);
		for (let i = 0; i < count; i++) {
			ids[i] = spawn(...(factory as SpawnFactory)(i));
		}
		return ids;
	}

	const despawn = (id: Id): Result<void, EngineError> => {
		if (!entities.has(id)) return err({ kind: "entity_not_found", id });
		entities.delete(id);
		for (const [key, store] of stores) {
			if (store.delete(id)) bump(key);
		}
		return ok(undefined);
	};

	const despawn_marked = (...markers: readonly Component<any>[]): number => {
		if (markers.length === 0) return 0;
		const marker_stores = markers.map(m => stores.get(m.key));
		if (marker_stores.some(s => !s)) return 0;

		let smallest = marker_stores[0] as Map<Id, unknown>;
		for (let i = 1; i < marker_stores.length; i++) {
			const s = marker_stores[i] as Map<Id, unknown>;
			if (s.size < smallest.size) smallest = s;
		}

		const targets: Id[] = [];
		outer: for (const id of smallest.keys()) {
			for (let i = 0; i < marker_stores.length; i++) {
				const s = marker_stores[i] as Map<Id, unknown>;
				if (!s.has(id)) continue outer;
			}
			targets.push(id);
		}

		for (const id of targets) {
			entities.delete(id);
			for (const [key, store] of stores) {
				if (store.delete(id)) bump(key);
			}
		}
		return targets.length;
	};

	const get_data = <T>(id: Id, c: Component<T>): Result<T, EngineError> => {
		const store = stores.get(c.key);
		if (!store || !store.has(id)) return err({ kind: "component_missing", id, component: c.name });
		return ok(store.get(id) as T);
	};

	const set_data = <T>(id: Id, c: Component<T>, data: T): Result<void, EngineError> => {
		if (!entities.has(id)) return err({ kind: "entity_not_found", id });
		const store = get_store(c);
		const had = store.has(id);
		store.set(id, data);
		if (!had) bump(c.key);
		return ok(undefined);
	};

	const remove = (id: Id, c: Component<any>): Result<void, EngineError> => {
		const store = stores.get(c.key);
		if (!store || !store.has(id)) return err({ kind: "component_missing", id, component: c.name });
		store.delete(id);
		bump(c.key);
		return ok(undefined);
	};

	const query = <C extends readonly Component<any>[]>(cs: C, opts?: QueryOpts): Query<C> => {
		const without = opts?.without ?? [];

		const tracked_keys = (): symbol[] => {
			const keys: symbol[] = cs.map(c => c.key);
			for (const w of without) keys.push(w.key);
			return keys;
		};

		const iterate = function* (check_mutation: boolean): Generator<readonly [Id, ...ComponentTuple<DataComponents<C>>]> {
			if (cs.length === 0) return;
			const required_stores = cs.map(c => stores.get(c.key));
			if (required_stores.some(s => !s)) return;

			let primary = required_stores[0] as Map<Id, unknown>;
			let primary_idx = 0;
			for (let i = 1; i < required_stores.length; i++) {
				const s = required_stores[i] as Map<Id, unknown>;
				if (s.size < primary.size) {
					primary = s;
					primary_idx = i;
				}
			}

			const keys = check_mutation ? tracked_keys() : [];
			const captured = check_mutation ? keys.map(k => version_of(k)) : [];
			let warned = false;
			const check = (): void => {
				if (warned) return;
				for (let i = 0; i < keys.length; i++) {
					if (version_of(keys[i] as symbol) !== captured[i]) {
						warned = true;
						const names = cs.map(c => c.name).join(", ");
						console.warn(`[forge] world.query([${names}]) iterator detected mid-iteration mutation. Snapshot via .collect() before mutating to avoid undefined behaviour.`);
						return;
					}
				}
			};

			outer: for (const id of primary.keys()) {
				if (check_mutation) check();
				const data: unknown[] = [];
				const primary_value = primary.get(id);
				for (let i = 0; i < cs.length; i++) {
					if (i === primary_idx) {
						if (primary_value !== true) data.push(primary_value);
						continue;
					}
					const s = required_stores[i] as Map<Id, unknown>;
					if (!s.has(id)) continue outer;
					const value = s.get(id);
					if (value !== true) data.push(value);
				}
				for (const w of without) {
					const s = stores.get(w.key);
					if (s && s.has(id)) continue outer;
				}
				yield [id, ...(data as ComponentTuple<DataComponents<C>>)] as const;
			}
		};

		return {
			each: fn => {
				for (const tuple of iterate(DEV)) {
					const [id, ...data] = tuple;
					fn(id, ...(data as ComponentTuple<DataComponents<C>>));
				}
			},
			collect: () => Array.from(iterate(false)),
			[Symbol.iterator]: () => iterate(DEV),
		};
	};

	const count = (): number => entities.size;

	const clear = (): void => {
		entities.clear();
		for (const [key, store] of stores) {
			if (store.size > 0) {
				store.clear();
				versions.set(key, (versions.get(key) ?? 0) + 1);
			}
		}
		next_id = 1;
	};

	return {
		spawn,
		spawn_many,
		despawn,
		despawn_marked,
		has,
		get: get_data,
		set: set_data,
		remove,
		query,
		count,
		clear,
		[internal]: {
			components_of: (id: Id) => {
				const out: Component<any>[] = [];
				for (const [key, store] of stores) {
					if (store.has(id)) {
						const c = components_by_key.get(key);
						if (c) out.push(c);
					}
				}
				return out;
			},
			stores: () => stores as unknown as ReadonlyMap<symbol, ReadonlyMap<Id, unknown>>,
			clear,
			spawn_at,
		},
	};
};
