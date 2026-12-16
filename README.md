# Delphi 0.2 — Oracular Generative Anchoring
Delphi turns an underspecified product vision into qualitative, user-approved functional and adversarial oracles. A native coding agent then reasons backward from those outcomes. Delphi is a coach, not a sandbox or coding-agent runner.

**Start here:** [the skill](skills/delphi/SKILL.md) · [the worked before/after](skills/delphi/references/discord-rolodex.md) · [method](skills/delphi/references/OGA.md)

## Use
Requires Node 22+ and a current Codex CLI with trusted lifecycle hooks for optional coaching. Install from the checkout:
```sh
npm link
delphi install-skill
cd /path/to/your/project
codex
```
Invoke `$delphi` and describe your project. Supply intent, operating environment/stress and optional visual references. The build agent runs `delphi compile`, which launches a fresh, inference-only Codex instance. Its sole job is extrapolating comprehensive oracles, not summarizing the brief or implementing the product. It receives the complete worked example, original inputs and any revision feedback; the full resulting narrative is returned to the builder and stored for review. Open `delphi console` in another terminal for a local, plan-style review, feedback, approval and progress view (or use `delphi review`, `delphi feedback "..."`, and `delphi approve DIGEST`). Ask Codex to run `delphi compile` again after feedback. To regenerate an inadequate draft from the original intent without priming the compiler with it, run `delphi compile` directly. The user approves the exact current proposal, not implementation details.

Approval in the native Codex conversation starts the build in that same turn. `delphi approve DIGEST` binds the current thread, and the builder immediately reads the approved contracts, plans and implements. For an already-approved project, run `delphi begin` in that project from the existing builder. The terminal need not have started in the project directory. Use `--only` on approve for export-only use.

For native automatic continuation, install the user-level hook once:
```sh
delphi install-hooks --user
```
Review/trust its definition with `/hooks` in Codex; reload/resume only if the installed Codex requires it for discovery. This hook is inert unless explicitly bound to an active project and does not depend on the terminal cwd. Without a trusted hook, approval still starts implementation in the current turn; automatic continuation across turns is not guaranteed. External dashboard approval cannot wake an already idle Codex session by itself. Codex retains its ordinary terminal, tools, authentication, permissions, approvals, and rate-limit behavior. Delphi never runs `codex exec` for the build agent. Only the separate oracle compiler uses a fresh noninteractive Codex session. It observes turn-end reports and supplies the next anchor-oriented prompt via the native Stop hook. `delphi pause` or Ctrl-C in the native session suspends coaching; `delphi activate` rearms it for a user-started session. The dashboard does not own or interrupt Codex.

Export without coaching:
```sh
delphi export /path/to/new-contract-directory
```
The exported Markdown and original images work as instructions in any capable agent. No Delphi runtime required.

## Upgrade from an earlier v0.2 build
Run `git pull`, `npm link`, and `delphi install-skill --replace` (which backs up the prior installed skill), then reload the skill in Codex or restart/resume the terminal. Existing unapproved projects can run `delphi compile` without reinitializing. The compiler uses the local Codex login and its own inference allocation; no API key or alternate model is assumed.

## Scope
Project state resides in .delphi/ in the target workspace; it can contain private project content, observations and paths. Do not publish it inadvertently. Coaching is voluntary, not a security boundary: the builder shares the workspace. The dashboard labels observations as agent-reported, not independent certification. Completion requires a reported integrated demonstration of all approved outcomes; a real blocker, interruption or lack of progress yields control. An unavailable report does not imply success. No native Codex version or live model trial is claimed by unit tests.

The former v0.1 controller and tests are preserved on the [v0.1 branch](https://github.com/DocWobble/Delphi/tree/v0.1). The v0.1 source remains available in this checkout for historical comparison but is not the v0.2 entry point. `npm test` exercises the v0.2 project and hook logic; `npm run test:legacy` runs the previous tests.
