---
"@f0rbit/forge": patch
---

Debug-surface Tier 5 — palette commands for replay round-trips backed by localStorage.

Two new built-ins, `replay-save <name>` and `replay-load <name>`, persist `{ snapshot, replay, head_tick }` triples under `forge:replay:<app_id>:<name>`. Save captures the current snapshot plus the input log recorded since boot; load restores the snapshot and resumes replay playback from the current tick. Combine with the existing snapshotter pattern — consumers opt in via:

```ts
import { boot } from "@f0rbit/forge/pixi";
import { snapshotter } from "@f0rbit/forge";

const snap = snapshotter().register(pos_c, pos_schema);

const app = (await boot({
  mount: "#app",
  app_id: "my-game",
  replay: { snapshotter: snap },
})).value!;

// then in-game:
//   /replay-save run-1
//   /replay-load run-1
```

`app_id` defaults to `"default"`. Without `replay.snapshotter`, `replay-save` returns `"replay disabled: pass replay: { snapshotter } to boot()"`.

The factory `replay_builtins({ world, snapshotter, recorder, input, get_app_id })` is exported from `@f0rbit/forge/debug` for consumers that build their own palette wiring.
