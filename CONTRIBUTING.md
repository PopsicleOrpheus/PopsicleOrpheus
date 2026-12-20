# Contributing

## Branches

| Branch    | Environment | What it holds                                          |
| --------- | ----------- | ------------------------------------------------------ |
| `dev`     | development | Day-to-day work. Every new branch starts here.         |
| `preview` | staging     | The next version, being tested before it goes out.     |
| `main`    | production  | What users download. Each release is tagged from here. |

Changes move one way: `dev` → `preview` → `main`.

All three branches are protected. Only the maintainers, Paolo Laurenti and Giacomo Tassone, can push to them or merge pull requests into them. Nobody can force-push to them or delete them.

## Pull requests

1. Fork the repository and create your branch from `dev`.
2. Run `./popsicle check` (types, lint, format, clippy) before you open the pull request.
3. Open the pull request against `dev`. One of the maintainers reviews and merges it.

Using AI for your pull request is fine, as long as you've tested the code yourself. Code conventions, for people and AI agents alike, are in [AGENTS.md](AGENTS.md).
