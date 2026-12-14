# Agent instructions

## Commits

- Commit your work when you reach a natural checkpoint, such as a completed fix or a self-contained part of a larger task. Use a clear, descriptive commit message.
- Review the diff before committing and include only your own changes for the task. Leave unrelated staged and unstaged changes untouched.

## Testing: do not run vitest by default

- **Do not run vitest** (`bun run test`, `bun test`, `bun run test:app`, `vitest`, `npx vitest`, `test:all`, `test:coverage`, etc.) after every change.
- **Never run the Excalidraw tests** (`packages/excalidraw/**`). Any vitest run must target specific non-Excalidraw files, or pass `--exclude 'packages/excalidraw/**'`.
- Only run tests when the user explicitly asks for it, or when you are writing/changing tests yourself — and then run **only the relevant file(s)** once, never in watch mode:
  `bunx vitest run path/to/file.test.ts`
- `bun run test` starts vitest in **watch mode** and never exits — never run it.
- For routine verification, prefer a typecheck (`bun run test:typecheck`) or lint on the files you touched.
