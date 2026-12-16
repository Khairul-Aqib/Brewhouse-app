# Brewhouse

A cozy Windows desktop app for chatting and coding with Claude Code, Codex and Gemini in one place.

- **Latte** (Claude), **Mocha** (Codex) and **Matcha** (Gemini) share one chat. Tag them with `@Mocha`, or ask several at once with `@Mocha @Latte discuss this`.
- Projects with their own chats and task board
- Built-in editor, terminal and browser
- Use it from your Android phone or another computer over Tailscale
- YouTube Music player, custom themes, auto-updates

Brewhouse runs the official `claude`, `codex` and `agy` apps with their own sign-ins. It is not affiliated with Anthropic, OpenAI or Google.

## Install

1. Download [Brewhouse-Setup.exe](https://github.com/Khairul-Aqib/Brewhouse-releases/releases/latest/download/Brewhouse-Setup.exe) and open it. It isn't code signed, so if Windows warns you, click **More info > Run anyway**.
2. Install and sign in to at least one of Claude Code, Codex or the Antigravity CLI.

## Run from source

Needs Windows and Node 22.12 or newer.

```
npm install
npm run check-windows
npm start
```

`npm test` runs the tests with stand-ins for the AI apps, so it spends no usage.

How each part works is in [docs/FEATURES.md](docs/FEATURES.md).

## Contributing

Fork the repo, make your change on a branch and open a pull request against `master`. Run `npm test` first. For anything large, open an issue before you start.

If you build your own installer, change `build.publish` in `package.json` first, or your build will update itself from this project's releases.

## Licence

[MIT](LICENSE). `src/core/blastRadius.js` is adapted from code by Anthropic PBC under [Apache-2.0](LICENSES/Apache-2.0.txt).
