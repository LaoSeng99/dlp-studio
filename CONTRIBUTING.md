# Contributing

This is a small side project, so replies may take a while. Issues and pull requests are welcome.

## Reporting a bug

Open an issue with the bug template. Please leave out private links: a direct link can contain a token that gives others access.

If a site stopped working, first try **Settings > Components > Check for updates**. If the same command also fails in yt-dlp itself, report it to [yt-dlp](https://github.com/yt-dlp/yt-dlp/issues) instead.

## Changing the code

Open an issue first for anything bigger than a small fix.

```powershell
npm install
npm run dev:fake       # the UI in a browser, with a fake backend
npm run tauri dev      # the real app
npm run build          # type check and build
npm test
cd src-tauri; cargo test --lib
```

A few rules:

- Whatever the app runs must show up in the command preview.
- Text goes in both files under `src/shared/locales`. A test fails if one is missing.
- No copyrighted titles, images or platform logos in tests, examples or screenshots.
- Nothing that works around DRM.
- No code copied from GPL or AGPL projects.
