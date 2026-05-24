---
"@f0rbit/forge": patch
---

`feat(debug)`: `palette.run(line)` — programmatic palette driver for AI / external tooling (Tier 3 of `.plans/debug-surface.md`).

Two new methods on `Palette`:

- `bind_ctx(provider: () => Ctx): void` — boot wires this once with a getter for the live `ctx`.
- `run(line: string): Promise<string>` — parses + executes `line` against the bound ctx and resolves to the same result string the on-screen palette + `/screenshot --console` show (errors are formatted via `unknown:` / `parse:` / `args:` / `error:` prefixes — same surface as `palette-pixi`).

`boot()` calls `pal.bind_ctx(() => ctx_obj)` automatically. Combined with Tier 1's `__forge` global, MCP / Chrome DevTools can now drive the palette without keyboard events:

```js
await window.__forge.palette.run("grant-xp 100");
await window.__forge.palette.run("dump-state");
```

`run` works whether or not the palette UI is open — it bypasses the input layer entirely. Calling `run` before `bind_ctx` resolves to a clear error string rather than throwing.

Patch bump (additive surface).
