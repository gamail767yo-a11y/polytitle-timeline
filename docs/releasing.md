# Source release checklist

This is a source distribution (not an npm registry package). Create a version tag only after the GitHub Actions CI for the intended commit is green. Do not move an existing published tag.

From an already checked-out copy:

```sh
npm ci
npm test
npm run browser:install
npm run test:browser
npm run demo
node scripts/compare.mjs
git rev-parse HEAD
```

On Linux, add `-- --with-deps` to the browser install command when needed. The Splat demo should use an empty output directory; a run intentionally fails rather than overwriting existing results.

For a source ZIP after reviewing and tagging that commit, run (in the repository):

```sh
TAG=v0.2.0
git archive --format=zip --prefix=polytitle-timeline-$TAG/ --output=../polytitle-timeline-$TAG-source.zip "$TAG"
python3 -m zipfile -t ../polytitle-timeline-$TAG-source.zip
shasum -a 256 ../polytitle-timeline-$TAG-source.zip
```

A GitHub Release can use the tagged source archives; attach custom assets only if their contents and checksums have been verified separately. Include the exact tag/commit, supported runtimes and evidence, and report any unsupported platforms, not just a test count.

The source archive includes the self-contained `proof/editor.html` for immediate offline use; smoke-test its real editor, timeline and JSON import/download entry points. It does not create a video.
