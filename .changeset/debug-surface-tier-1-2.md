---
"@f0rbit/forge": patch
---

`feat(debug)`: new `boot({ debug: true })` surface — Tier 1 screenshot + Tier 2 state-inspection global. Additive; production builds (default `debug: false`) pay no runtime cost (no `window.__forge`, no palette commands registered).

```ts
import { boot } from "@f0rbit/forge/pixi";
import { is_dev } from "@f0rbit/forge/debug";

const app = (await boot({ mount: "#game", debug: is_dev() })).value!;

// Tier 1 — screenshot
const blob = await app.screenshot(); // Blob ("image/png")

// Tier 2 — single global per page exposes the boot-time refs
window.__forge?.world;
window.__forge?.palette.exec("dump-state", ctx);
```

New palette commands (registered only when `debug` is truthy):

- `/screenshot` — triggers a browser download of the current frame
- `/screenshot --console` — base64-encodes + logs a `data:image/png;base64,...` URL (useful for MCP-driven smoke tests)
- `/dump-state` — emits `{ entities, components, resources, time }` as JSON

`BootOpts` adds `debug?: boolean | DebugSurfaceOpts` (default `false`). The previous `BootOpts.debug?: Debug` field — used only to inject a custom `Debug` instance — has been renamed to `BootOpts.debug_impl?: Debug` to free the canonical `debug` slot. `__dev__` continues to work as a back-compat alias for `debug: true`.

`App` gains `screenshot: () => Promise<Blob>` (always present; no-op when `debug: false`). Time controls (`/pause`, `/step`, `/slowmo`, `/resume`) and replay export (`/replay-save`, `/replay-load`) land in later forge minors.
