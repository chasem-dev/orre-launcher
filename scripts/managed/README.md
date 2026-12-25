# Managed campaign runner

The launcher bundles this directory outside the Electron archive. Run from here with a clean environment. Only the launcher selects the adapter. Never source a file from a campaign.

The SDK runtime and MIT notice in `sdk/` come from [orre-launcher-sdk at ed7c0f7](https://github.com/chasem-dev/orre-launcher-sdk/tree/ed7c0f77f3e0a1f5e46f9c73b4e0a73d7440b7af). Copy `VERSION`, `orre_game.h`, `orre_runtime.c`, `render.patch`, `register.py`, `campaign.sh`, `run.sh`, `sdk.py`, `sync_tree.py` and `xd.sh` from its `src/orre-sdk/` plus its root `LICENSE` when updating. Review the diff and update the accepted release in `src/project-catalog.js`.

The Shadow Legacy adapter is specific to the approved first-party revision. Its asset pipeline uses native generators and Python and Node modules, so pin both the commit and the source tree independently of the live catalog. Keep the adapter separate from the reusable SDK. The campaign's own development commands and license are unchanged.
