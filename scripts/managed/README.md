# Managed campaign runner

The launcher bundles this directory outside the Electron archive. Run from here with a clean environment. Only the launcher selects the adapter. Never source a file from a campaign.

The SDK runtime and MIT notice in `sdk/` come from [orre-launcher-sdk at 6a247ad](https://github.com/chasem-dev/orre-launcher-sdk/tree/6a247ad9a61af564cb4f047caf3920c404d181c1). Copy `VERSION`, `orre_game.h`, `orre_runtime.c`, `render.patch`, `register.py`, `campaign.sh`, `run.sh`, `sdk.py`, `sync_tree.py` and `xd.sh` from its `src/orre-sdk/` plus its root `LICENSE` when updating. Review the diff and update the accepted release in `src/project-catalog.js`.

The Shadow Legacy adapter is specific to the approved first-party revision. Its asset pipeline uses native generators and Python and Node modules, so pin both the commit and the source tree independently of the live catalog. Keep the adapter separate from the reusable SDK. The campaign's own development commands and license are unchanged.
