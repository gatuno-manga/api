@GEMINI.md

## Test Execution Warning

Running all tests at once (`npm run test` or `npm run test:e2e`) is a risk to the user's computer (high CPU/RAM usage and Jest worker pressure). Always run **only** the tests for the modified module or files (e.g., `npx jest src/<module>/` or `npm run test -- <path/to/spec>`). Reserve full-suite runs for CI or when the user explicitly asks for them.
