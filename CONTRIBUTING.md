# Contributing to strip-think

Thanks for wanting to help! Bug reports, test cases, docs fixes and new features are all welcome.

## Good first contributions

Look at the issues labelled [good first issue](https://github.com/z00mggwp/strip-think/labels/good%20first%20issue).
A failing case you hit in real life, added as a test, is always a great first PR.

## Development

```bash
git clone https://github.com/z00mggwp/strip-think.git
cd strip-think
npm install
npm run check   # lint + typecheck + tests
npm run build
```

- Keep the package **zero-dependency**.
- Every behaviour change needs a test in `test/`.
- Add a line to `CHANGELOG.md` under *Unreleased*.

## Pull requests

Small, focused PRs are reviewed fastest. Describe what changed and why; CI must be green.
By contributing you agree that your work is released under the MIT license.
