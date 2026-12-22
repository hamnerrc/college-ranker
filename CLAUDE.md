# College preference calculator

One-page TypeScript app (Vite, no framework) ranking US colleges by the user's priorities. Every push to `main` tests, builds and deploys.

- File map: `README.md`, "How it fits together". Which file to edit for a given change: the table under "Working on it".
- `npm test` before and after every change, `npm run build` to type-check. Both run `scripts/pack.ts` first.
- Never open `data/programs.json`, `data/schools.json` or `src/data/packed.json` (blocked in `.claude/settings.json`). Query them with a short `node -e` that prints a few rows.
- Don't run `npm run data` unless asked: it rebuilds the data, and a full refresh uses most of a day's OpenAlex requests.
- Keep it light: no framework, web font or animation, and nothing running when the user isn't touching it.
- Nothing the user enters leaves the browser. Saved state must keep loading after changes (`tests/state.test.ts`).
