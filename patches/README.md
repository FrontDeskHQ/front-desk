# Dependency patches

## `@live-state/sync` 1.0.0-canary-7

Only `dist/server.js` changes. The bundle is minified, so the patch looks large; it carries `rootQuery` through `buildSteps` into the step key (`fe`), and uses the full JSON as that key instead of its 32-bit hash.

Without it, the key of a nested step has no trace of the query it belongs to. Two users who load their own workspaces with the same `include` then share one nested node, tied to whoever subscribed first. New rows of one workspace reach browsers in other workspaces, and nested live updates stop for the member they belong to.

The hash is gone for the same reason: with enough users connected, two queries of different workspaces can hash to the same key and share a node.

Remove this patch once a live-state release fixes [live-state#226](https://github.com/pedroscosta/live-state/issues/226).
