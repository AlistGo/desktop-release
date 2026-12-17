# desktop-release
 

## Desktop 3 releases

Push a new `v3.x.y` tag to this repository. The Release workflow tags `AlistGo/desktop` at `v2`, pins the exact commit for every platform and uses Rust 1.99.1 for Tauri v1. Retries reuse that source tag. The workflow assembles both updater manifests from the same signed bundles and marks the draft as Latest only after verifying all six platforms and uploaded checksums. A failed build leaves the previous release available.

Retry failed jobs from the same run while its artifacts remain available. Use a new version for a source change or a previously published release. Run the offline release checks with `node --test scripts/v3-release.test.mjs`.

## Desktop 4 releases

Use the manual **Release Desktop 4** workflow (`release_v4.yml`) with a new `v4.x.y-beta.N` or `v4.x.y` tag. The workflow pins desktop/v3, stable core and rclone, signs six platform builds, validates signatures and remote digests, publishes the immutable version, then advances only `beta-v4` or `stable-v4`. Both channel releases are prereleases and every 4.x release uses `make_latest=false` to preserve 3.x Latest. No 4.x tag push triggers the legacy 3.x workflows. Draft-only mode never advances either channel.

The previous v4.0.0-beta.1 draft is a trial, not a public release. The first fresh release is v4.0.1-beta.1; existing 4.0.0 test installs require a one-time manual install to join the Beta channel. Secrets: MY_TOKEN for private source/package access and TAURI_SIGNING_PRIVATE_KEY (or legacy TAURI_PRIVATE_KEY) plus optional password.
