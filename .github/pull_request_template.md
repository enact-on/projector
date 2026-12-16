<!--
Title: a Conventional Commit with scope, e.g. `feat(cli): ...`, `fix(templates): ...`, `docs(web): ...`.
Open an issue or discussion before major feature work.
-->

## Summary

<!-- What changes and why. For a generator change, name the stacks or options it affects. -->

## Linked issue

<!-- Closes #123, or "none". -->

## Verification

<!-- Tick what you ran and paste the result of anything that failed or was skipped. -->

- [ ] `bun run check` (oxfmt + oxlint)
- [ ] Type checks for the packages touched (`check-types`, `check-test-types`)
- [ ] Relevant tests (`cd apps/cli && bun run test`, `bun test packages/template-generator/test`, `bun test apps/web/test`)
- [ ] Template or generator changes: generated samples installed, type-checked and built (`bun run test:samples`, or `BTS_BUILD_SAMPLES=1` with `BTS_BUILD_SAMPLE_FILTER`)
- [ ] Tests added or updated for the behavior change

## Screenshots

<!-- Web UI changes only: screenshots or a GIF. Delete otherwise. -->
