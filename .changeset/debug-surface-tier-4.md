---
"@f0rbit/forge": patch
---

Add canonical debug time controls (`/pause`, `/resume`, `/step`, `/slowmo`, `/normal`) — debug-surface tier 4. Gated behind `boot({ __dev__: true })`. When enabled, `App.tick` is wrapped at the framework level so gameplay systems remain oblivious — they don't need to check a `paused_r` resource. Render-stage systems continue to tick during pause so visuals stay responsive.

```ts
import { boot } from "@f0rbit/forge/pixi";

const app = (await boot({ mount: "#game", __dev__: true })).value!;
await app.palette.exec("pause", app.ctx());     // simulation freezes; renderer still ticks
await app.palette.exec("step 5", app.ctx());    // advance exactly 5 gameplay ticks
await app.palette.exec("slowmo 0.25", app.ctx());
await app.palette.exec("resume", app.ctx());    // clears pause + resets slowmo to 1
```

Resources are exposed at `debug_pause_r` (`{ value: boolean }`) and `slowmo_r` (`{ factor: number }`); both are populated automatically when the time controls register. `App.time_controls` exposes `is_paused()` and `slowmo_factor()` for programmatic inspection.

**BREAKING:** the previously-shipped `pause`, `resume`, and `tscale` built-in palette commands in `src/palette/builtins.ts` have been **deleted**. They used the `time.scale = 0` anti-pattern — `time.advance(real_dt)` increments the accumulator by `real_dt * scale`, so with `scale = 0` the accumulator never fills, `sch.tick` never fires, and any release system that's supposed to restore `scale = 1` never runs (permanent freeze). The replacement Tier 4 commands wrap `App.tick` instead of mutating `time.scale`. Consumers that registered `builtins(...)` and relied on these names will need to migrate to `__dev__: true` (commands register automatically) or rebind the legacy names locally. None of the echo subsystems used the deleted commands — every one ships its own `paused_r`.
