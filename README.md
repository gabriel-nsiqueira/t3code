<p align="center">
  <a href="https://t3.codes">
    <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="T3 Code logo" />
  </a>
</p>

<h1 align="center">T3 Code</h1>

<p align="center">The open-source control plane for coding agents.</p>

<p align="center">
  <a href="https://t3.codes/download"><strong>Download</strong></a> ·
  <a href="https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824">iOS</a> ·
  <a href="https://play.google.com/store/apps/details?id=com.t3tools.t3code">Android</a> ·
  <a href="https://app.t3.codes">Web</a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="https://discord.gg/jn4EGJjrvv">Discord</a>
</p>

<p align="center">
  <a href="https://t3.codes">
    <img src="./.github/readme/hero.webp" width="100%" alt="T3 Code on desktop with a finished Claude thread, next to the phone app asking to approve a command from Codex" />
  </a>
</p>

T3 Code runs the coding agents on your machine and gives them one fast interface. Start a thread at your desk, then approve the next step from your phone.

It works with Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx, and any [ACP](./docs/user/providers-acp.md) agent. If an agent is set up on your computer, T3 Code can control it.

## This fork

`gabriel-nsiqueira/t3code` is Gabriel's fork of the T3 Code server. Only the server is forked. The desktop and phone apps stay on upstream nightly, and the fork is a few commits on top of the nightly tag it was built from, so it moves to each new nightly with a rebase.

### What it adds

- **Voice server read aloud.** `apps/server/src/speech/VoiceServerSynthesis.ts` wraps the local read aloud provider. While the voice server in `~/dev/tools/voice-server` answers, its voices appear as the Voice server model under Read aloud > Local in the app's settings, next to the built in local models, and that model's replies are spoken by the voice server instead of audio.cpp. The app needs no change, since it gets every model and voice from the server.
- Text goes to the voice server in pieces of up to 300 characters, as WAV without the Whisper check and with its readable rewrite, which turns code names, file names, versions and numbers into words with short pauses around them for English voices. It is encoded to MP3 like the other local models. Since the rewrite changes the words, highlighted words can drift slightly from the audio. Its PCM goes to the word timing model when that model is installed. The voice server has no speed control, so the app changes the playback rate instead.
- `T3CODE_VOICE_SERVER_URL` points it at another voice server. The default is `http://127.0.0.1:8765`.
- `fork/` holds the build and install scripts and the fork's release feed, which git ignores.

### Branches

`main` is an upstream nightly tag plus the fork's commits. The `upstream` remote is pingdotgg/t3code and `origin` is this fork. To move to a newer nightly, rebase the fork's commits onto its tag, then run the speech tests and the changed files check before building:

```sh
git fetch upstream --tags
git rebase --onto v<new nightly> v<old nightly> main
pnpm install --frozen-lockfile
vp test run apps/server/src/speech
node scripts/check-changed.ts v<new nightly>
```

### Building

A build needs the Node version in `package.json` engines, pnpm 12.26.0 installed with npm since Node 26 ships no corepack, cargo for the resource monitor, and a `.env` at the repository root with the public T3 Connect values of official builds: `T3CODE_RELAY_URL`, `T3CODE_CLERK_PUBLISHABLE_KEY` and `T3CODE_CLERK_CLI_OAUTH_CLIENT_ID`. Official builds bake these in from upstream's repository variables, so they are read out of an installed official binary, and without them T3 Connect stops working. git ignores `.env`.

```sh
nvm use 26.14.0
pnpm install --frozen-lockfile
fork/build.sh 0.1.18-preview.20261220.1
```

Fork versions use the preview track, named after the nightly they sit on with their own counter. t3 refuses to move a nightly install to a version that reads as stable, such as one with `+fork` build metadata, and lets any track move to a preview. The archive is signed ad hoc for this Mac and not notarized, which is all a local install needs, and it leaves out upstream's telemetry settings.

### Installing

```sh
fork/install.sh 0.1.18-preview.20261220.1
```

The script serves `fork/feed` on `127.0.0.1:8781` and runs `t3 update` with `T3CODE_RELEASE_BASE_URL` pointing at it. t3 checks the archive against `SHA256SUMS`, unpacks it under `~/.t3/runtime/versions`, and runs the new build's database check before switching. Decline the restart it offers and restart later with `t3 service restart`, since agent sessions run on that service. A preview build has no update feed, so the service never replaces it on its own.

To go back to upstream, run `t3 update --channel nightly --allow-downgrade`. A preview version sorts above every nightly of the same base version, which is why going back needs `--allow-downgrade`.

## What you get

- **Your subscriptions.** T3 Code does not resell tokens. It drives the agents you are already signed in to.
- **Every agent in one place.** Change models in the middle of a thread. Let Claude hand a task to Codex.
- **Desktop, web, and phone.** One server, and every client shows the same threads. There are apps for iOS and Android.
- **Remote ready.** Run agents on any machine. Connect over your local network, Tailscale, or [T3 Connect](./docs/user/remote-access.md).
- **Git built in.** Each thread can work in its own worktree. Review the diff, then commit, push, and open a pull request with one button.
- **Fast.** Performance is a feature here. We measure it, and we treat a dropped frame as a bug.
- **Open.** Source code is MIT licensed. If you don't like something, fork it under your own branding (see [Trademarks and forks](#trademarks-and-forks)).

## Install

### Desktop app

[Download T3 Code](https://t3.codes/download) for macOS, Windows, or Linux. You can also use a package manager:

| Platform       | Command                                                              |
| -------------- | -------------------------------------------------------------------- |
| macOS          | `brew install --cask t3-code`                                        |
| Windows        | `winget install T3Tools.T3Code` or `scoop install extras/t3code`     |
| Arch Linux     | `yay -S t3code-bin`                                                  |
| Nix            | `nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code`         |
| Debian, Ubuntu | `.deb` from [Releases](https://github.com/pingdotgg/t3code/releases) |

If you haven't added the Extras bucket, run `scoop bucket add extras` before installing with Scoop.

### Command line

This installs the `t3` command. Run `t3` to start the server and open the web app.

```bash
curl -fsSL https://t3.codes/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://t3.codes/install.ps1 | iex
```

To try it once without an install, run `npx t3@latest`.

### Phone

Get the app from the [App Store](https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824) or [Google Play](https://play.google.com/store/apps/details?id=com.t3tools.t3code). Then follow [remote access](./docs/user/remote-access.md) to connect it to your computer.

### Sign in to an agent

T3 Code needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`.

[Provider setup](./docs/user/install.md#providers) has the steps for each agent. [Install T3 Code](./docs/user/install.md) covers nightly builds, AppImage, WSL, and NixOS.

## "Wait, what are you selling me?"

Nothing. We built T3 Code because we wanted the best possible development experience with agents. We were inspired by existing solutions like the Codex desktop app, Conductor, Claude Desktop and Cursor Glass, but none met our bar.

We wanted something performant, remote-ready, and truly open. If we ever go the wrong direction, we want you to have everything you need to fork the source code and build the tool that you want, under your own name and branding.

## Documentation

- [Install and first run](./docs/user/install.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

[All docs](./docs/README.md) has the full list.

## Contributing

We have limited review capacity. Small, focused fixes are the most likely to be merged. Features need an approved discussion first.

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before you report a bug or open a pull request.
- Put feature requests in [Ideas](https://github.com/pingdotgg/t3code/discussions/categories/ideas).
- Build from source with the [development runbook](./docs/operations/00_development.md#first-checkout). The [architecture overview](./docs/internals/01_architecture.md) explains how it works.
- Get help in [Discord](https://discord.gg/jn4EGJjrvv).

## License

The source code in this repository is licensed under the [MIT License](./LICENSE).

## Trademarks and forks

The MIT license applies **only to the source code**. It does not grant any rights to T3 Tools, Inc.'s trademarks, branding, or trade dress, including the **T3 Code** name, wordmark, logos, and application icons.

If you fork, redistribute, or build on T3 Code's source code:

- **Use your own branding.** Replace the T3 Code name, wordmark, logos, and application icons in any public fork, redistributed build, website, package, or app store listing.
- **Be explicitly clear that your project is unofficial.** Do not use the T3 Code name, wordmark, logo, or branding in your own projects without making it unmistakably clear that your project is unofficial and not affiliated with or endorsed by T3 Tools, Inc.

Using our name, wordmark, logo, or branding in a way that suggests official status or affiliation is trademark infringement and unlawful. **Any project indicating or implying that it is an official version of T3 Code when it is not will be pursued to the full extent of the law.**

See [TRADEMARK.md](./TRADEMARK.md) for the full trademark and branding policy.
