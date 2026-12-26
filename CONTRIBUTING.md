# Contributing

Issues and pull requests are welcome. This is a small side project, so replies may take a while.

## Reporting a bug

Use the bug template: the steps, the exact error text, and what you expected instead. Leave out private links, because a direct link can contain a token that gives others access.

If a site stopped working, first try **Settings > Components > Check for updates**. If the same command also fails in yt-dlp itself, report it to [yt-dlp](https://github.com/yt-dlp/yt-dlp/issues) instead.

## Pull requests

The code here is written with AI, so please use an AI coding agent for your change too. [`CLAUDE.md`](CLAUDE.md) has the rules it needs (in Chinese).

A pull request needs a clear purpose and passing tests, including one for what you changed. For anything bigger than a small fix, open an issue first.

```powershell
npm install
npm run dev:fake       # the UI in a browser, with a fake backend
npm run tauri dev      # the real app
npm run build          # type check and build
npm test
cd src-tauri; cargo test --lib
```

- Whatever the app runs must show up in the command preview.
- Text goes in both files under `src/shared/locales`. A test fails if one is missing.
- No copyrighted titles, images or platform logos in tests, examples or screenshots.
- Nothing that works around DRM.
- No code copied from GPL or AGPL projects.
