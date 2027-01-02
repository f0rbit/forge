@~/.claude/AGENTS.md

# @f0rbit/forge — agent notes

This repo IS the npm package `@f0rbit/forge`. The `dist/` output is what ships. Game source NEVER lives here — games are separate repos that consume forge from npm (or via `bun link` during dev).

## Package shape

- Single published package, ESM-only, eight subpath exports: `.`, `./pixi`, `./debug`, `./storage`, `./presets`, `./grid`, `./light`, `./autotile`.
- Every public entry point is one of those subpaths. New surface = a deliberate edit to the `exports` map in `package.json`, a new `src/<sub>/index.ts` barrel, a `rolldown.config.ts` entry and a section in `docs/src/data/exports.ts`. Nothing is exported by accident.
- `./light` is implemented under `src/pixi/light/` (it needs pixi), not `src/light/`. `./autotile` also needs pixi: it imports `sprite_c` from the pixi entry.
- `src/index.ts` is the main entry (ECS / schedule / time / rng / resources / input / replay / anim / snapshot / palette).
- `src/pixi/` is the **only** directory allowed to import `pixi.js` or `@pixi/*`. All renderer-coupled code lives here.
- Starlight's "On this page" only sees markdown headings, so `reference.mdx` writes one heading per subpath by hand: a new section in `exports.ts` needs its heading, `<span id>`, `CategoryList` and `ApiTable` there too. Each subpath has one table, so categories are listed above it and named in each row's description (`data/api-rows.ts`).

## Build chain

- **Rolldown** bundles JS (`rolldown -c`). Multi-entry config in `rolldown.config.ts`, one entry per subpath, externalises `@f0rbit/corpus`, `zod`, `pixi.js`, `@pixi/*`.
- **`tsc -p tsconfig.build.json`** emits `.d.ts` only (declarations are a separate pass; Rolldown does not currently do dts).
- `bun run build` chains `clean -> rolldown -> tsc`. Output: `dist/<sub>/index.js` + `dist/<sub>/index.d.ts` matching the `exports` map exactly.
- ESM-only. No CJS for v1. `"sideEffects": false` for tree-shaking.

## Peer-dep policy

- `pixi.js` is `peerDependencies` (optional, `^8`). Consumers bring their own pixi; non-pixi consumers skip it entirely.
- `@f0rbit/corpus` and `zod` are direct `dependencies`. Don't drift without intent.
- Promote `zod` to peer-dep only if consumer-side version drift becomes a real problem.

## Code style overrides (project-specific)

- **Records of functions over classes.** Factories (`world()`, `time()`, `input()`, `debug()`, `palette()`, `store()`) return objects whose methods close over local state. No `this`, no inheritance.
- **Single-word, lowercase API.** `world.spawn`, `time.advance`, `input.pressed("jump")`, `debug.line(a, b)`, `palette.register(...)`, `store.save(...)`. Compound names only when truly necessary.
- **`@f0rbit/corpus` `Result<T, E>` at every fallible boundary.** Never throw, never try/catch. The single permitted try/catch site is wrapping a foreign call (PIXI, fs, Gamepad API).
- snake_case data fields, camelCase functions, PascalCase types, kebab-case files.
- No code comments unless genuinely non-obvious business logic.

## Determinism contract (hard rule)

- No `Date.now()`, no `Math.random()`, no `setTimeout` / `setInterval` outside `src/pixi/`. Use `time` and `rng` resources.
- Browser non-determinism is quarantined to `src/pixi/`.
- Insertion-ordered systems, sorted entity iteration, seeded RNG forks per subsystem.
- A `tools/no-throws.ts` lint script (added in Phase 2) enforces these globals + the no-pixi-outside-src/pixi rule.

## Testing

- Integration-first under `test/`. In-memory fakes / Provider pattern over mocks.
- Test helpers (`harness`, `scripted-source`, `snapshot-diff`) live under `test/helpers/` and are NOT part of the published surface.

## Release

- `.github/workflows/publish.yml` runs on every push to `main` (and `workflow_dispatch`). It publishes to npm (OIDC, no token) only when `package.json`'s `version` differs from npm's latest, so merging a version bump IS the release.
- `bun run gate` = frozen install → `check:determinism` → typecheck → tests (`CI=true`) → build → in `docs/`: frozen install, tests, `docs:samples`, `astro check`, build.
- Shipping: no GitHub job runs on PRs. `main` requires a PR and the `signoff` check. Flow: push → `ci signoff` (runs the gate on the Mac and posts the status; sign off again after every push) → `ship <pr#>`. Policy is `.github/ci.json`.
- Changesets in single-package mode (added in Phase 5).

## Canonical design doc

`PLAN.md` is the source of truth for design until v1 ships. Read §3 (architecture), §4 (API surface), §8 (build), §9 (phases) before making API or structural changes.

## Documentation

Docs live in `docs/` as a private Astro Starlight workspace, modelled on `~/dev/corpus/docs` and `~/dev/ui/docs`. Theme, header, footer and the landing and reference components come from the shared docs kit: `docsKit` from `@f0rbit/ui/starlight` (version in `docs/package.json`) in `docs/astro.config.mjs`. Don't add ui style imports or `components/starlight/` overrides here; fix the kit instead. `custom.css` is for site-specific rules only.

- The docs compile the library from `../src`, never from npm or `dist/`: `docs/forge-source.mjs` derives the Vite aliases from the root `exports` map, and `docs/tsconfig.json` mirrors them in `paths` (add a new subpath there too). Root dependencies must be installed before building the docs.
- `cd docs && bun run test` runs `docs/test/` with a preload that resolves `@f0rbit/forge` to `../src` (also for `coin-collector`). The root `bunfig.toml` keeps plain `bun test` inside `test/`.
- `astro check` and `astro build` pass with styling broken: after a ui or Starlight bump, compare the built pages.
- No arrow, tick or emoji characters in rendered text outside code: use `Icon` from `@f0rbit/ui/landing/Icon.astro` (Solid: the `Icon*` components), or words in `exports.ts` and frontmatter. `bun run docs:glyphs` checks the built `dist/`. A reworded heading keeps its old id with a `<span id>` above it.
- `bun run docs:samples` in `docs/` type checks every `ts` fence against `../src`. Each fence is its own module. Main-entry and `/light` exports are imported for you, so a bare `world`, `input`, `time`, `debug` or `palette` means the factory: declare the instance (`declare const input: Input;`) or go through `app.` / `ctx.`.
- `tools/check-exports.ts` (run by `test/check-exports.test.ts`) fails when `docs/src/data/exports.ts` and the public exports drift.

- Pages: `docs/src/content/docs/**/*.mdx` — MDX is the single source of truth. There is no `USAGE.md` (removed in v0.1.5; the docs site is the canonical reference).
- Sidebar config: `docs/astro.config.mjs`.
- Local dev: `bun run docs:dev` (preview at `localhost:4321/forge/`); `bun run docs:build` from the repo root surfaces broken sidebar slugs and link errors.
- Deploy: `.github/workflows/docs.yml` builds and publishes to `https://f0rbit.github.io/forge/` on push to `main` (or via `workflow_dispatch`). The library-build step is intentionally absent; the workflow installs root dependencies and the docs install, then builds against `../src`.
- The docs workspace is excluded from the published npm tarball (see `package.json` `files`).

## Rendering architecture

forge uses a **two-stage RenderTexture pipeline**, not a transformed container tree. Important consequence: `app.render.world.worldTransform` is identity even though the visible world is scaled-and-centered on the canvas. Don't try to invert the scale via `Container.toLocal()` — it'll return canvas coords unchanged.

```
Pixi Application
└── app.stage                          [no transform; pixel-space root]
    ├── surface_sprite (Sprite)        [scale = viewport.scale, pos = viewport.offset]
    │   ↑ texture = render_texture
    │
    ├── render.debug_overlay (Container)   [no transform; CANVAS pixel space — bypasses world filters]
    └── render.palette_overlay (Container) [no transform; CANVAS pixel space]

Offscreen, NOT a child of stage:
app.render.world (Container)           [no transform; DESIGN/VIEW pixel space]
    └── (sprites at cell_to_world coords)
```

See [Concepts → Coordinate systems](./docs/concepts/coords/) for the canonical canvas↔world↔cell helpers (`event_to_world`, `screen_to_world`, `cell_to_world`, etc.). **Never reimplement fit-scale math.**

## Debug surface (v0.5.1+)

Forge exposes a single canonical debug surface gated by `boot({ debug: true })`. Production builds pay zero cost: the gate early-returns in `make_debug_surface`, no `window.__forge` is installed, no palette commands are registered.

### Tier 1+2 (v0.5.1) — screenshot + globals

- **`App.screenshot(): Promise<Blob>`** — always present (`noop` when `debug: false`). `make_screenshot({ renderer, target })` tries `renderer.extract.image(target)` first, falls back to `renderer.extract.canvas(target).toBlob(...)`, and emits an empty `image/png` Blob if both fail — callers don't feature-detect.
- **`window.__forge = { app, world, res, schedule, time, rng, palette, screenshot }`** (single global per page) — set when `debug: true`. Pass `{ global: false }` to suppress.
- **`/screenshot`** (default download) **+ `/screenshot --console`** (base64 `data:image/png;base64,…` URL to console, for Chrome DevTools MCP to scrape).
- **`/dump-state`** — world entity counts + resource snapshot to console as JSON.
- The disposer unregisters commands + deletes `__forge`.

### Tier 3 (v0.5.2) — programmatic palette

- **`palette.run(line): Promise<string>`** — async wrapper around `palette.exec`, returns the formatted result line. Errors come back as `unknown:` / `parse:` / `args:` / `error:` strings; `run` never throws and always resolves to a string. Use `palette.exec(line, ctx)` directly when you need the structured `Result<string, CommandError>`.
- Exposed at `__forge.palette.run` automatically — `__forge.palette` IS the live Palette instance, so any method added to the Palette type appears on `__forge.palette` with no extra plumbing in `make_debug_surface`.
- `boot()` calls `pal.bind_ctx(() => ctx_obj)` so MCP can do `await window.__forge.palette.run("grant-xp 100")` end-to-end.

### Tier 4 (v0.5.3) — time controls

- **`/pause` / `/resume`** — flip `debug_pause_r.value`. When paused, the `App.tick` wrapper short-circuits and `time.advance` is NOT called. Render-stage systems still tick (visuals stay responsive).
- **`/step [n=1]`** — only valid while paused; temporarily clears the gate, runs N internal ticks, re-pauses.
- **`/slowmo <factor>`** — `slowmo_r.factor` multiplies `real_dt` before it reaches `time.advance`. `factor = 0` is effectively a pause via zero accumulator advancement; `factor = 1` is normal.
- **`/normal`** (and `/resume`) reset the slowmo factor to 1.
- Uses an `App.tick` wrapper (skip `time.advance` when `debug_pause_r.value === true`) — NOT `time.scale = 0` (per the gate-resource pattern; the `time.scale = 0` anti-pattern's release-system trap is documented at echo AGENTS.md "Game-state gates").
- **DELETED in v0.5.3 (BREAKING):** `pause_cmd`, `resume_cmd`, `tscale_cmd` from `src/palette/builtins.ts` — broken-by-design, replaced by the gate-resource versions above.
- Note: render stage still freezes during pause — that's a separate forge-wide architectural change (decoupling render from `time.advance`).

### Tier 5 (v0.5.4) — replay export

Persistable replay round-trips driven from the palette. Composes the existing `snapshotter`, `replay.record`, and `replay.play` primitives behind two built-ins with `localStorage` as transport.

- **`/replay-save <name>`** — calls `snapshotter.take` + `recorder.dump`, packages the result, writes JSON to `forge:replay:<app_id>:<name>`.
- **`/replay-load <name>`** — reads the same key, validates against `replay_export_schema`, calls `snapshotter.restore`, then attaches a `replay.play` player so subsequent input is driven from the saved log.
- Opt-in via `boot({ replay: { snapshotter: my_snap } })` — forge doesn't ship a default snapshotter; consumers register their components.
- **`app_id?: string`** BootOpt for multi-app namespacing; defaults to `"default"`.
- Commands register even when `replay.snapshotter` is absent — they return `"replay disabled: pass replay: { snapshotter } to boot()"` for discoverability rather than silently no-oping.
- JSON payload shape: `{ version, app_id, name, timestamp, head_tick, snapshot, replay }`. Human-readable; inspect / mutate from devtools.
- For consumers wiring their own palette (not using `boot()`), import `replay_builtins` from `@f0rbit/forge/debug` and pass `{ world, snapshotter, recorder, input, get_app_id, attach_player? }` directly.
- **`localStorage` access is inlined** at the call site (~12 LOC `try { ls.setItem/getItem }`) — there is no exported `localstorage_store()` helper. Storage adapters across forge consumers are tracked as a deferred promotion candidate; consolidating prematurely would block independent evolution.

Example:

```ts
import { boot } from "@f0rbit/forge/pixi";
import { snapshotter } from "@f0rbit/forge";

const snap = snapshotter()
  .register(pos_c, pos_schema)
  .register(vel_c, vel_schema);

const app = (await boot({
  mount: "#app",
  app_id: "my-game",        // defaults to "default"
  replay: { snapshotter: snap },
})).value!;
```

### Gotchas

- **`BootOpts.debug` is the canonical gate.** The pre-existing custom-Debug-injection field was renamed to `BootOpts.debug_impl` (rarely used). `__dev__` is a back-compat alias for `debug: true` and gates every tier the same way.
- **Non-determinism in `src/debug/` is allowed but must be annotated.** `Date.now()` for screenshot filenames, `console.log` for `/dump-state` and `/screenshot --console` — all carry `// non-deterministic-ok: debug palette command`. The `tools/no-throws.ts` lint enforces the annotation.
- **Result handling stays internal.** `make_debug_surface` uses `@f0rbit/corpus` Result through; the user-facing API boundary flattens to Blob / Promise<string>. No throws.
- **`palette.run` requires `bind_ctx` first.** Called before binding (e.g. on a freestanding `palette()` instance with no boot), it resolves to a clear error string rather than throwing.
- **Gate-resource pattern, NOT `time.scale = 0`.** `time.advance(real_dt, each)` increments the accumulator by `real_dt * scale`. With `scale = 0`, the accumulator never fills, `sch.tick` never fires, and any release system that's supposed to restore `scale = 1` never runs — permanent freeze. The Tier 4 wrapper sits at `App.tick` and either skips the call entirely (pause) or scales the `real_dt` argument (slowmo). `ctx.time.scale` is never mutated. Downstream subsystems that need their own paused-state for gameplay (level-up modal, dialogue freeze, hitstop) should follow the same shape: a gate resource + early-return in gameplay systems + the release system MUST NOT gate on itself. See echo AGENTS.md "Game-state gates" and arena FRICTION §1.

### Headless-pixi helper

`test/helpers/headless-pixi.ts` — call `install_headless_pixi()` at the top of any test that boots a real `App`. Extracted in v0.5.1 from `test/pixi/render.test.ts`.

## Pixi v8 gotchas

Patterns that have repeatedly tripped up forge contributors and consumers. Bake these in — they don't surface as errors, they surface as silent visual failures.

1. **Array uniforms**: use `{ type: 'vec4<f32>', size: N, value: array }`, NOT `{ type: 'array<vec4<f32>, N>', value: array }`. The latter throws at filter construction in Pixi v8.
2. **Float texture filtering**: `rgba32float` + `scaleMode: "linear"` silently returns `vec4(0)` on Chrome/Edge WebGL2 (no `OES_texture_float_linear`). Use `rgba8unorm` with a CPU-side scale factor, OR `rgba16float`. Pixi sets `gl.LINEAR` unconditionally without extension check.
3. **Sprite anchor for tile-aligned entities**: `g.cell_to_world(cx, cy)` returns cell CENTER. Sprites with `anchor: { x: 0.5, y: 0.5 }` at this position render correctly with NO additional offset. Don't add `+ tile/2`.
4. **Container `worldTransform`** is lazy. Calling `container.worldTransform` outside the render loop may return stale identity values. For coord transforms, use `app.camera.screen_to_world` (it reads from `viewport()`, which is always up-to-date). Avoid `container.toLocal()` for canvas→world conversions — see "Rendering architecture" above.
5. **Sprite z-order across stages**: if some sprites get `sprite_c` at startup (e.g. autotile) and others at post (e.g. `sprite_attach_system`), default insertion order is unstable. Set explicit `sprite_c.z` (with `sortableChildren = true` on the parent) for any layer whose ordering matters.
6. **`BufferImageSource` `scaleMode`**: set `addressModeU/V: "clamp-to-edge"` for grid textures or you'll get seam-wrap artifacts at world boundaries.
7. **Custom Filter uniforms shared between vertex + fragment** must be declared `highp` explicitly in fragment GLSL ES 3.0 — default precision is mediump and Pixi v8 will silently fail to link the program.
