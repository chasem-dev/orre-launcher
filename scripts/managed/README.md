# Managed campaign runner

The launcher bundles this directory outside the Electron archive. Run from here with a clean environment. Only the launcher selects the adapter. Never source a file from a campaign.

The SDK runtime and MIT notice in `sdk/` come from [Orre Launcher SDK Beta 3](https://github.com/chasem-dev/orre-launcher-sdk/tree/v1.0.0-beta.3). Copy `VERSION`, `orre_game.h`, `orre_runtime.c`, `render.patch`, `register.py`, `campaign.sh`, `run.sh`, `sdk.py`, `sync_tree.py` and `xd.sh` from its `src/orre-sdk/` plus its root `LICENSE` when updating. Review the diff and keep the releases accepted in `src/project-catalog.js` in sync with the bundled SDK. Beta 3 supports both Beta 2 and Beta 3 projects.

Only the first-party Shadow Legacy repository uses this adapter. Its builds include native generators and Python and Node modules. Before running them, the launcher checks the selected release or main commit, manifest and GitLab source tree against the downloaded Git objects. Repository approval trusts that publisher’s future compatible releases and main commits. Keep the adapter separate from the reusable SDK.
