# Simulated-board tests

`npm run build` in the repo root, then in this folder: `npm install && npm test`.

`sim.mjs` fakes a Web Serial port and a MicroPython REPL (raw REPL protocol, reset behaviour, a tiny file system, a resident
display after boot that causes MemoryError if the wizard does not park `main.py`). It does not interpret Python; it matches the
scripts CYD Studio sends. It proves the wizard's protocol, cleanup and generated config, not that real hardware accepts them.
