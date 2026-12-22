# Contributing to Polytitle Timeline

Small, reproducible changes and thoughtful feedback are welcome. This project is an early offline editor developed with AI assistance; we review changes and rely on tests rather than claiming exhaustive validation.

## Setup and checks

- Use Node.js 22+ and npm; install the exact dependencies with `npm ci`.
- `npm test` builds and runs the browser-free tests.
- `npm run demo` and `node scripts/compare.mjs` exercise the synthetic PolyLight scene.
- `npm run browser:install -- --with-deps` installs the pinned Chromium and its Linux dependencies. On other systems, use `npm run browser:install`.
- `npm run test:browser` opens the built standalone document and exercises editing and export.

Please include a small fixture or an actual expected result when adding a test. Examples must be original or appropriately licensed. For text shaping reports, include the exact public sample string, locale, direction, browser, OS and fonts if known; don't include private subtitles/scripts. Where fonts differ, assert the supported display policy and Unicode boundaries, not cross-platform pixel equality.

## Scope

Current scope is an animated title and portable timing JSON. Full video rendering, automatic translation and a new font engine are not part of the current project. Include what you ran and any limitations in your pull request. Check for an existing issue first; for larger changes, discuss the design before implementing. See [verification](VERIFICATION.md) and [MIT license](LICENSE).
