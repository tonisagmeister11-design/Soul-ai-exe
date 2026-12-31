# example-pack: a plugin to copy

This folder is a complete music-skill plugin (interface 1) that `studio.py plugin check` passes: one data file of each
kind, a guide, and the manifest listing every file with its SHA-256. Copy it, rename it (`name` in the manifest), replace
the entries with your own, then run `studio.py plugin check <folder>`; it names each problem. Every entry here is labelled
`taste`: an entry that rests on a source is `sourced` and cites it.

## demo

The style entry `example-pack:example/demo` (a family of this plugin, `example`, and one entry): a tempo range, one review
check made not to ask, a treatment naming this plugin's own tool. Use it in a project as `"style": "example-pack:example/demo"`.
