# Working in this repository

## OpenSpec comes first

Every task that changes behaviour, the wire protocol, the data directory, a public API or the UI starts with an OpenSpec change. Do not write implementation code before the change's planning artifacts exist and the user has reviewed them.

1. **Propose.** Create the change under `openspec/changes/<name>/` with its proposal, design, spec deltas and tasks (the `openspec-propose` skill does this in one step).
2. **Review.** Stop and let the user read the plan. Fold their decisions back into the artifacts (`openspec-update-change`).
3. **Apply.** Implement the tasks in order, ticking each one in `tasks.md` as it is finished (`openspec-apply-change`).
4. **Archive.** When the work is merged, sync the spec deltas into `openspec/specs/` and archive the change (`openspec-archive-change`).

A task needs no OpenSpec change only when it alters no behaviour at all: a typo, a comment, a dependency bump with no code change, or a refactor that keeps every spec scenario true.

The current behaviour of the system is described in `openspec/specs/`. Read the specs a task touches before planning it, and treat a conflict between the code and a spec as something to raise, not something to decide silently.

## Constraints that are easy to miss

- The repository is a Yarn workspaces monorepo (`packages/*`). Use `yarn`, never `npm`; `yarn build`, `yarn typecheck` and `yarn test` run from the root. `packages/core` is compiled and the other packages use its `dist`, so rebuild it after changing it. `yarn dev` keeps a server and dashboard running that follow edits; it must not be running while `yarn test` runs, because both write the compiled output.

- `openspec/config.yaml` holds the project context for planning: which surfaces need a migration plan, the data-safety rule, the erasable-syntax rule for `packages/core`, `packages/plugin` and `packages/headless-client`, and the rule that packages use each other only by name.
- Sync behaviour is verified end to end in `packages/e2e/test/sync.test.ts` against a real server. A change to sync behaviour needs a test there.
