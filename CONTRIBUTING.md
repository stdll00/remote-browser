# Contributing

Thanks for helping improve Remote Browser. Small, testable changes with a clear compatibility or
operator benefit are easiest to review.

## Setup

Use Node 22.23.1 and pnpm 9.15.9:

```bash
corepack enable
pnpm install --frozen-lockfile
CHROME_PATH=/path/to/chromium pnpm run ci
```

For normal development:

```bash
MIRROR_ACCESS_PASSWORD=dev-only CHROME_PATH=/path/to/chromium pnpm dev
```

The gateway listens on port 3000 and Vite on 5173 unless overridden.

## Change guidelines

- Preserve the semantic DOM path; do not replace it with a pure pixel desktop.
- Keep CDP private and Chromium sandboxing enabled.
- Keep all `@rrweb/*` packages on one exact version.
- Add deterministic unit or fixture coverage for behavior changes.
- Prefer a fresh snapshot and bounded recovery over unbounded queues or fragile repair logic.
- Do not add real credentials, private page captures, browser profiles, or downloaded artifacts.
- Document user-visible configuration and threat-boundary changes.

Run `pnpm format` only on files you intend to change, then run `pnpm run ci`. Container changes should
also pass `pnpm smoke:compose`.

## Pull requests

Explain the problem, the chosen boundary, verification commands, and any security or compatibility
tradeoff. Keep unrelated refactors separate. By submitting a contribution, you agree that it is
licensed under Apache License 2.0.

For vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a detailed public issue.

## Running individual CI checks

GitHub Actions runs the checks independently. The `quality` job requires the full matrix to pass.
Use `pnpm test:unit` for the four Vitest suites. After `pnpm build`, run the browser checks
with `CHROME_PATH` set to a Chromium executable:

- `pnpm --filter @mirror/agent test:acceptance` for the recorder
- `pnpm test:p2-diff` for the mirror harness
- `pnpm test:rtc-media` for media (requires FFmpeg and a display or Xvfb)
- `pnpm p2-diff:ci` and `pnpm p2-diff:oopif:ci` for DOM and cross-site frame fidelity

Run the two fidelity commands sequentially on a shared host. They acquire the same lock.

## Gateway performance

Run `pnpm bench:gateway` with the pinned Node version on an idle machine. Compare the median
of at least three runs on the same host. Each scenario warms up six times and reports p50 and
p95 milliseconds over 31 samples of 2,000 synthetic multilingual rrweb events. Batches flush
every 20 events for a reproducible comparison across zero, one, eight and eight stalled viewers.

The benchmark measures hub ingestion and fan-out to in-memory sockets. It checks retained events
and send counts and reports the uncompressed UTF-8 payload size across all recipients. It excludes
network latency, WebSocket compression, initial join traffic and browser rendering. Run the
browser fidelity checks separately when changing the delivery path.
