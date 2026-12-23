# MathCAT

MIT license, included in `mathcat.js`. Built from
[MathCATForJS](https://github.com/daisy/MathCATForJS) and
[MathCAT](https://github.com/daisy/MathCAT) at the commits in
[`build-mathcat.mjs`](../../../../scripts/build-mathcat.mjs), which also lists its changes to them.

`mathcat.js` is the generated JavaScript, and `mathcat.wasm`, in
[`release-assets/`](../../../../release-assets/), the library with its English speech rules. Only
reader releases on the update channel carry `mathcat.wasm`: converted books don't, and the reader
fetches it only on pages with equations.
