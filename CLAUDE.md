# Working on Reclaimer

## Running the checks

This machine has 8 cores. The browser tests take four workers, and each game keeps about two cores busy, so they need it to themselves.

- Run one heavy thing at a time. Heavy: `npx playwright test`, `npx vitest run`, `npm run look` and the other picture tools, `npm run build`, and Blender.
- Do the quick checks first, and only then the browser tests: `npm run typecheck`, then `npm test`, then `npm run test:e2e`.
- Never put the browser tests in the same batch of commands as anything heavy, and don't start anything heavy while they run in the background. Reading files is fine.
- Don't edit `src`, `e2e` or the config while the browser tests run. The dev server reloads the page under them.
- While working on something, run only the tests about it: `npx playwright test -g "part of the name"`. Run the whole suite once, before a commit.
- Before a full run, make sure no earlier one is still going (`pgrep -fl "playwright test"`). Stop only what you started.

## When a test fails

- Read the error before running it again. "browserType.launch: Timeout", or a timeout while setting up "context", means the browser never opened and the game was never tested. Anything that got as far as an `expect` is a real failure until shown otherwise.
- Run what failed again by itself, with nothing else going. If it passes, say that it failed first and why.
- Don't raise a timeout, add retries or loosen a check to get a pass.
