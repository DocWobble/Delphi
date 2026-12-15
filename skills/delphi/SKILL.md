---
name: delphi
description: Activate Delphi for substantial product builds, redesigns or complex integrations when the user wants an autonomous anchor-governed development mode. Not for routine edits.
---
# Delphi: the forklift
Use the user's normal interactive agent session. Delphi is a force multiplier, not an execution sandbox. Do not start a second build agent or mechanically restrict the builder. Delphi launches a separate, single-purpose Codex instance solely for oracle extrapolation.

## Compile
Read [OGA](references/OGA.md), then the complete [Discord Rolodex transformation](references/discord-rolodex.md). The example is the primary reference for the quality and shape of the output, not a reusable list of requirements. For larger interconnected systems also read [AisleMarker](references/aislemarker.md).

Gather the user's intended product and intended environment/stress, and any mockups. Do not ask the user to enumerate defects or write a specification. Preserve the supplied words and images. If a material decision about intent or authority cannot be inferred, ask only that question; resolve ordinary design and engineering uncertainties yourself.

In the target workspace, use the installed `delphi` command (or `node /path/to/Delphi/src/v02/cli.mjs`). If this is a new project, save the user's original input as text files and run:
```sh
delphi init "Project name" intent.md environment.md mockup.png
```
Omit the image argument if there is no visual target. Read `delphi show` for existing inputs and state. Run `delphi compile` in the project workspace. This starts a fresh Codex instance whose only assignment is **extrapolation, not summarization**. It receives the original intent, environment, visual references, full worked example, and dedicated [compiler instructions](references/COMPILER.md). It returns the complete narrative oracles to the builder for review. Do not generate a substitute proposal yourself, provide your own compressed interpretation as compiler input, or plan the build while compilation is underway. If the compiler fails, report the actual blocker rather than silently falling back to builder-generated anchors.

Read and present the full returned oracles (or open the complete documents in `delphi console` and point the user to them). Never replace the review with a summary. Show the exact digest. The human can approve explicitly in the native conversation, in which case you may run `delphi approve DIGEST` in response to that explicit approval, or directly in the local console. If feedback is given, record it with `delphi feedback "feedback text"` and run `delphi compile` again; the fresh compiler receives the previous proposal and feedback. No implementation before approval. Do not infer approval from silence or vague encouragement.

## Build
The user can export the anchors, or explicitly enable coaching with `delphi activate` and install the project hooks with `delphi install-hooks`. These are user actions, not instructions to install trusted hooks silently. The user reviews hooks via Codex /hooks and starts or resumes the normal interactive Codex terminal (restart if the hook definitions were not loaded). No codex exec for the builder, injected permission profile, tool interception, or parallel goal loop. The separate inference-only compiler is the sole exception.

Read the approved `.delphi/approved/functional.md`, `adversarial.md`, `handoff.md`, and supplied images. Treat them as binding outcome contracts. Use [execution guidance](references/AGAE.md); design your own plan and build autonomously under the normal permissions. Do not substitute completing a task list or passing internal tests for actual behavior. If the human asks to stop or an external approval, authentication, resource or scope decision is necessary, yield. Never invent observed outcomes. At the end of each build turn, append the report defined in handoff.md to your normal response. Delphi will keep the same session oriented toward the remaining outcomes. On context compaction read the approved contracts again. When every scene and visit is realized, perform a final integrated review and report all outcomes against the same finished artifact. Turn off coaching when the project is complete or the user asks to leave this mode.
