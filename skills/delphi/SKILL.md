---
name: delphi
description: Activate Delphi for substantial product builds, redesigns or complex integrations when the user wants an autonomous anchor-governed development mode. Not for routine edits.
---
# Delphi: the forklift
Use the user's normal interactive agent session. Delphi is a force multiplier, not an execution sandbox. Do not start a second coding agent or mechanically restrict the builder.

## Compile
Read [OGA](references/OGA.md), then the complete [Discord Rolodex transformation](references/discord-rolodex.md). The example is the primary reference for the quality and shape of the output, not a reusable list of requirements. For larger interconnected systems also read [AisleMarker](references/aislemarker.md).

Gather the user's intended product and intended environment/stress, and any mockups. Do not ask the user to enumerate defects or write a specification. Preserve the supplied words and images. If a material decision about intent or authority cannot be inferred, ask only that question; resolve ordinary design and engineering uncertainties yourself.

In the target workspace, use the installed `delphi` command (or `node /path/to/Delphi/src/v02/cli.mjs`). If this is a new project, save the user's original input as text files and run:
```sh
delphi init "Project name" intent.md environment.md mockup.png
```
Omit the image argument if there is no visual target. Read `delphi show` for existing project inputs, feedback and state. Infer the completed product from them; produce a JSON proposal file with this shape:
```json
{
  "destination": "One coherent description of the finished result",
  "functional": [{"id":"F1","title":"A scene title","narrative":"The user journey: actions, observations, transitions and outcomes."}],
  "functionalAcceptance": "When the complete journey is successful",
  "adversarial": [{"id":"A1","title":"A visitor or encounter","narrative":"Concrete circumstances, pressure, actions and expected behavior.","resistance":"What a safe and acceptable outcome looks like, including failure behavior."}],
  "jointAcceptance": "What constitutes the real finished product"
}
```
The IDs are only for progress reporting. Write the substantive text as natural narrative at the depth of the worked examples, not isolated requirements, CSS selectors, test scripts, or architecture. Functional scenes form a connected workflow from the user's (and agent's, where appropriate) perspective. Adversarial encounters are a few targeted realistic situations with successful resistance. Infer which situations matter from the project and environment. Preserve supplied mockups as the visual authority; do not generate competing wireframes. No arbitrary count of scenes or visits. Do not write tests or plan implementation before approval.
Run `delphi propose proposal.json`. Present the generated oracles in full, like a plan. The human can approve in the native conversation by explicitly approving the exact shown digest; only in response to that explicit approval may you run the matching approve command for them. Alternatively, the human can open the local review console using `delphi console` in a separate terminal, or read `delphi review`. Apply their feedback and regenerate affected portions, preserving unaffected IDs and content. Do not infer approval from silence, vague encouragement or a request for revisions. The human approves the exact digest in the console or with `delphi approve DIGEST`. No implementation before approval.

## Build
The user can export the anchors, or explicitly enable coaching with `delphi activate` and install the project hooks with `delphi install-hooks`. These are user actions, not instructions to install trusted hooks silently. The user reviews hooks via Codex /hooks and starts or resumes the normal interactive Codex terminal (restart if the hook definitions were not loaded). No codex exec, injected permission profile, tool interception, or parallel goal loop.

Read the approved `.delphi/approved/functional.md`, `adversarial.md`, `handoff.md`, and supplied images. Treat them as binding outcome contracts. Use [execution guidance](references/AGAE.md); design your own plan and build autonomously under the normal permissions. Do not substitute completing a task list or passing internal tests for actual behavior. If the human asks to stop or an external approval, authentication, resource or scope decision is necessary, yield. Never invent observed outcomes. At the end of each build turn, append the report defined in handoff.md to your normal response. Delphi will keep the same session oriented toward the remaining outcomes. On context compaction read the approved contracts again. When every scene and visit is realized, perform a final integrated review and report all outcomes against the same finished artifact. Turn off coaching when the project is complete or the user asks to leave this mode.
