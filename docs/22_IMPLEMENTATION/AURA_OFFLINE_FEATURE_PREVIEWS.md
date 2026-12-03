# Offline feature preview proof

The safe automatic lane can execute a fixed, already reviewed operation without
installing or executing a proposed implementation. Its first proof,
`grayscale-rgb-v1`, uses only Python's standard library and takes packed,
already-decoded RGB bytes up to 512 × 512 pixels. It returns new RGB bytes and
SHA-256 digests of the input and result. The original bytes remain unchanged.

A proposal can select the exact built-in recipe ID, but cannot supply source
code, an interpreter, a path, a package, or an account or paid service. This
preview has no filesystem or network I/O. It does not publish or activate
features, and is not wired to the HUD, MCP registry, or an HTTP endpoint.
Connecting a caller is separate from defining and testing this apply boundary.
Unknown operations fail closed; discovering software with a free license does
not by itself make that software eligible for automatic execution.

Run the focused checks from `core`:

```console
uv run --frozen pytest -q tests/test_offline_feature_preview.py
```
