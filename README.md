# Delphi

**Release status:** public developer preview. Delphi turns a reviewed specification into a content-hashed execution contract, dispatches coding agents within explicit limits, and tracks independent verification receipts against the exact candidate. Includes a local run console, examples and regression tests.

[Quick start](#run) · [Live console](#live-run-console) · [Method documents](method/)

A local Node 22+ controller for Oracular Generative Anchoring and Anchor-Governed Autonomous Execution. The first cloud adapter invokes the installed Codex CLI using its existing ChatGPT sign-in. A provider-neutral `Agent` interface owns the boundary between the controller and the agent runner.

## Run

On Linux, install Node 22+, Codex CLI, `flock`, and `bwrap` (for protected local checks). Use a dedicated candidate directory and start with only files intended for the agent. For example, check out a working copy into a new directory. Generate Mode writes there in place.

```sh
npm ci
codex login status
DELPHI_ROOT="$PWD" # run from the cloned repository root
oga() { node --experimental-strip-types "$DELPHI_ROOT/src/cli.ts" "$@"; }

oga anchor draft --intent intent.md --stress stress.md --mockup board.png --out ./draft
oga anchor establish --draft ./draft --references references.json --approve
oga generate --anchor ANCHOR_ID --workspace /absolute/path/to/candidate --turns 12 --seconds 900
oga status --run RUN_ID
```

Drafting writes the OGA briefs and unresolved issues. Establishment binds the exact reviewed inputs under a content hash. Review `draft/draft.json` and its mockups, then supply the intended result, one explicit resolution per unresolved issue, and the established obligations. See [the shift-board reference set](examples/shift-board/references.json) for an example. Its resolutions correspond to the example's original draft and may need updating if redrafted.

Each obligation has an ID, anchor kind, standard, examination procedure, and examiner. Leave the examination scope broad enough for an adversarial examiner to surface unfamiliar deficiencies. A local obligation can use `"examiner": "local"` with a named `.mjs` check beside `references.json`. Approve the script together with the references. The controller copies it into the package and runs it with Node in a separate read-only, network-disabled Linux namespace with `/candidate` and `/anchor` inputs. Exit 0 means observed pass, exit 1 means observed rejection, and other outcomes are unproven. Reserve exit 1 for explicit rejections and use other codes for unavailable dependencies or failed examination setup.

For a required independent or human examination, give the examiner the actual candidate, governing references, and access authorized by the anchor. Collect their observations and evidence, then provide an array of receipts. Each receipt carries `anchor`, `candidate`, `obligation`, `examiner`, `verdict` (`PASS` or `FAIL`), `observation`, and `record` (a local evidence file outside the candidate workspace). The operator confirms the receipts and their provenance when running:

```sh
oga resume --run RUN_ID --receipts receipts.json --approve
```

Carry forward all applicable receipts when resuming the same candidate. A changed candidate requires new receipts. The controller will run the local checks again and can send a material rejection to the coding agent for repair. Operator confirmation is the trust boundary for external evidence. Receipt import does not independently authenticate the examiner or reproduce their observations.

## What is recorded

State lives in `~/.local/state/anchor-generate-harness`. It includes the established packages, per-turn context, decision units, raw observed runner events, usage, candidate hashes, examined snapshots, and check results. Treat these files as private. Generate Mode exits 0 on complete and 2 for a run closed as blocked or partial. A partial result is inspectable and keeps unobserved gates unproven.

The Codex adapter uses a scoped permission profile. Agent tools get minimal runtime reads, the Codex executable, and read or write access to the declared workspace according to phase. Agent command network access, web search, hooks, apps, and inherited MCP configuration are disabled. Codex itself retains the existing sign-in for model requests. Keep unrelated sensitive files outside the workspace. Use a Codex CLI build with permission profiles and Linux sandbox support. The controller pins candidate file contents and modes, excluding Git metadata. Symlinks and snapshots above 128 MiB are rejected. Codex turn count and wall time are hard dispatch limits. Provider token usage is recorded when reported and is not a hard per-token meter.

```sh
npm run typecheck
npm test
```

## Connect another cloud agent

Use `--agent /absolute/path/to/adapter` with a trusted executable you control. The adapter receives one JSON `AgentTurn` on stdin and returns one JSON `AgentResult` on stdout. The TypeScript interface in `src/agent.ts` defines the fields. In particular, the request includes the phase, prompt, image paths, workspace, write flag, response schema, and deadline. Report raw events and usage where the provider supplies them. The executable is responsible for enforcing its workspace permissions and deciding how to authenticate. The controller still checks the frozen package, tracks candidate changes, and owns examination and closeout. Codex is the live-tested connector.

## Shift-board example

The example includes the input intent, stress profile, a desktop mockup, and an established reference set. Its browser examiner is a separate process that serves the delivered HTML locally and interacts with it in Chromium. It requires Playwright and a locally installed Chromium browser. It emits browser observations and screenshots for the operator to review and use as evidence.

```sh
PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  node examples/shift-board/examine.mjs /path/to/candidate /path/to/evidence
```

## Live run console

Use a Linux host with Node 22, Codex sign-in, and the `flock`, `bwrap`, `diff`, and `zip` utilities. Install the locked dependencies with `npm ci`. Browser examiners require a compatible local Chromium installation. The checksum example uses Google Chrome at `/opt/google/chrome/chrome`.

```sh
oga console --port 4317
```

Open `http://127.0.0.1:4317`. Choose **New run** to draft and establish references or select an existing package. The optional starting directory is copied into a dedicated candidate directory. The console and the existing CLI share established packages. Historical CLI runs appear read-only. Use the console for same-run checkpoints, browser dispatch, pause, resume, and evidence export.

V1 console routes live under `/api/v1`. The run event stream supports `Last-Event-ID` and the `after` cursor. The SQLite journal records a checkpoint with each event. If the controller restarts during a dispatch, the next run view identifies the uncertain outcome and lists changes observed in the workspace. Continuing requires an operator action and reorientation. A dispatch that was already reserved remains counted.

A `browser` obligation binds a reviewed `.mjs` script at establishment. The script runs under bwrap with a private network namespace, read-only `/candidate` and `/anchor`, a writable `/evidence` directory, and the installed Playwright module under `/node_modules`. Exit 0 passes, exit 1 records an observed rejection, and setup failure must use a different exit code. Save screenshots inside `/evidence`. A `codex` obligation dispatches a fresh read-only review. Its transcript is available for adjudication. An operator can submit a firsthand observation or a reproduced finding against the exact examined snapshot. Cloud prose leaves the gate unproven on its own.

To reproduce the checksum trial, use the mockup and briefs in `examples/checksum`. Review the generated draft and adjust the example's resolutions to match that draft before approval. Upload `browser-check.mjs` with the reference set. Set the same trial allowance ID during drafting and run setup to share six total Codex dispatches across drafting, implementation, examination, and resume. Trial IDs are durable, so use a fresh ID for a genuinely new trial. Provider token figures are reported usage, and a dispatch limit does not cap the tokens used inside a dispatch.

Managed runs are also available through the CLI while the console is running. Use `oga run list`, `oga run show --run ID`, or `oga run start --run ID`. The `pause`, `stop`, `examine`, `receipt`, and `export` subcommands use the same controller and checkpoint. Creation and receipt submission accept the API request body as a JSON file with `--body`. Export accepts `--out FILE`.

### Agent-generated anchors

Use **New run → Draft and establish anchors**. Enter the intended outcome and functional goals under **Intent**, and describe what the result should withstand under **Stress profile**. Visual references are optional. Delphi first asks the agent for OGA briefs, then asks it to generate the visual state references, functional journeys, and independent examiner visits. It renders any generated state views locally. The review shows each anchor's source excerpt alongside the proposed reference. Answer a material question or suggest a correction in plain language, inspect the revision, and approve the exact package. The generated workflow requires no hand-authored checklist, script, or JSON.

Generated browser journeys run against a ready-to-serve candidate with an `index.html` entry point. Delphi freezes their structured operations and the trusted runner with the approved package. For a visit that explicitly permits input variations, a fresh examiner can vary the inputs of an approved journey while preserving its selectors and expected outcomes. A protected browser observation can reject a candidate under that standing authority. Other observations and proposed probes remain available for adjudication. A single successful probe cannot pass the whole adversarial visit by itself.

Use **Trace this anchor** in **Anchors & findings** to follow decisions, candidate changes, and examinations. The exported `METHOD.md` provides the same starting points for an outside reviewer. Existing packages and historical runs remain readable. Use the managed console and `oga run` interface to execute generated packages.
