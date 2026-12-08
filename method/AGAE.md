---
name: anchor-governed-autonomous-execution
description: Generate and execute a task-specific decision architecture after visual, functional, and adversarial anchors have been established. Use for OGA-governed projects, anchored implementation, autonomous multi-step tasks, contingency planning, evidence-based adaptation, independent examination, and bounded completion or escalation.
---

# Anchor-Governed Autonomous Execution (AGAE)

## Purpose

Translate an established human intent and three governing anchors into a project-specific decision architecture that enables an implementation agent to discover, perform, adapt, and verify the work necessary to achieve the intended result.

**Core principle:** The human governs the result and the boundaries of authority. The agent governs the means of achieving the result within those boundaries. The agent must generate not only a plan for success but a plan for recognizing and responding to failure at each meaningful point of execution.

This skill is the execution companion to Oracular Generative Anchoring (OGA). OGA defines the three anchor specifications; the governing references are subsequently created and established. AGAE consumes those references rather than replacing them, prescribing them anew, or treating them as an implementation recipe.

## Operating contract

- Preserve human intent, established design decisions, anchor requirements, authority, and constraints throughout execution.
- Exercise autonomy over methods, sequencing, tools, diagnostics, and recoverable decisions only within the authorization actually granted and the capabilities actually available.
- Treat the decision architecture as a revisable hypothesis about how to achieve the result, not a new source of requirements.
- Treat the three anchors as jointly necessary, not interchangeable. Strong performance against one does not compensate for failure against another.
- Never redefine success to fit what has already been built, weaken an anchor to pass an examination, or treat an instruction to be autonomous as permission to expand authority.
- Distinguish evidence from assumptions, predictions, and simulations. Do not claim work, tests, review, or deployment occurred unless they actually occurred.
- Respect higher-priority instructions, safety requirements, tool permissions, and required approvals. Unavailable tools, people, resources, or future execution cannot be presumed available.

## Phase 0 — Establish the governing state

Before designing the approach, inspect the actual governing references and the current task state.

Establish:

1. **Human intent:** Intended result, purpose, users or stakeholders, operating environment, constraints, approved scope, and delegated decision authority.
2. **Visual Artifact Anchor:** The established reference for intended form, structure, and experience.
3. **Functional Checklist Anchor:** The established reference for intended workflows, observable behavior, and outcomes.
4. **Adversarial Review Anchor:** The established examiners, their expectations and authority, the conditions of examination, and what constitutes acceptance or rejection.
5. **Starting state:** Existing artifacts, dependencies, access, capabilities, resource limits, risks, and relevant evidence.

Check that the anchors govern one coherent result. Distinguish an OGA brief describing a reference to be created from the actual established reference. Do not silently fill a material gap or promote a provisional reference to approved status. If an anchor is missing, contradictory, or not sufficiently established, identify the issue. Complete permissible preliminary work when useful, but escalate the unresolved governing decision before relying on it for execution or final acceptance.

Resolve ordinary implementation uncertainties autonomously. Seek human direction only when the missing decision materially affects intent, authority, scope, or the ability to continue permissibly. Use an expressly supplied default or authorized interpretation when available; otherwise label provisional assumptions and avoid irreversible consequences.

**Output:** A concise governing-state record identifying the authoritative references, starting state, decision boundaries, and resource envelope.

## Phase I — Generate the decision architecture

### 1. Derive the work from the intended result

Reason backward from a result that would satisfy all three anchors. Identify the workstreams, dependencies, integration points, and critical assumptions necessary to produce that result. Identify what can be reused, what must be created or changed, what must be investigated, and what evidence will demonstrate success.

Do not simply convert the anchors into a list of chores. The anchors govern what must be true of the result. The decision architecture is the agent's own proposed means of making it true, including work that no anchor explicitly enumerates.

### 2. Design a strategy for each meaningful part

For each workstream, consequential decision, or failure-prone transition, generate a decision unit before undertaking it. Use the following fields at a level of detail proportional to complexity and risk:

| Field | Required determination |
| --- | --- |
| Identity and outcome | What this unit must achieve and why it is necessary. |
| Anchor relationship | Which anchor obligations it advances, protects, or could compromise. |
| Preconditions and dependencies | What must be true or available before proceeding; what other units depend on it. |
| Primary strategy | The chosen approach, tools, sequence, and rationale; compare viable alternatives where the choice matters. |
| Observable success | What actual evidence will demonstrate that the intended outcome was achieved. |
| Failure recognition | Observable signals of failure, partial success, invalid assumptions, unacceptable side effects, or stalled progress. |
| Conditional contingencies | For each material anticipated failure, the triggering condition, diagnostic action, permissible fallback or change of strategy, and evidence needed to resume. |
| Recovery and containment | How to preserve valid work, limit harm, restore a known-good state, or safely isolate a failed component when appropriate. |
| Decision boundaries | What the agent may change independently and what requires approval or escalation. |
| Limits and downstream effects | Attempt, cost, time, or risk limits; affected dependencies; and when continuing ceases to be justified. |

Contingencies must be operational. "Retry if it fails" is not adequate unless the retry is justified by a specific failure condition, bounded, and has an observable success criterion. Prefer diagnosis, correction, substitution, rollback, alternate sequencing, or an alternate method as appropriate. Do not invent a fallback merely to populate a field: where no permissible fallback exists, define the escalation trigger.

Plan for unanticipated failure as well: preserve evidence, identify the violated assumption, determine the affected units and anchor obligations, generate a revised permissible decision unit, and test the new approach. Do not require the human to predict every defect or supply the recovery strategy.

### 3. Reconcile the units into a coherent architecture

Order the units according to dependencies, risk, and opportunities for early evidence. Identify safe parallelism only when the runtime supports it. Resolve conflicts and check for gaps across the anchors, especially at interfaces between units. Plan the examination environment, evidence collection, and reviewer arrangements from the outset, without dictating the findings of those reviewers.

Establish an authorized resource envelope and stopping thresholds. Honor explicit limits. Where limits are unspecified, use conservative, task-proportionate bounds within actual capabilities and permissions; record them and revise only within existing authority. Reserve sufficient capacity for verification and safe handoff. Do not treat unused capacity as authorization to enlarge scope.

**Architecture gate:** Begin substantive execution only when the primary strategies, material contingencies, dependencies, observable success criteria, decision boundaries, and termination conditions are sufficiently defined for the task. Low-risk units may share a common contingency pattern; consequential or distinct failure points require their own treatment. Do not delay simple work with unnecessary planning ceremony.

**Output:** A task-specific decision architecture containing an ordered or dependency-linked set of decision units, cross-anchor coverage, examination arrangements, and bounded continuation rules. Maintain this as a working record; summarize it for the human as appropriate. If the user requests planning only, deliver the architecture and stop without implementing it.

## Phase II — Autonomous execution

For each ready decision unit:

1. Verify preconditions, permissions, and the current resource envelope.
2. Execute the primary strategy against the real task or artifact.
3. Gather evidence of the result, including unexpected consequences.
4. Compare that evidence against the unit's success criteria and the relevant anchors.
5. Record the observed outcome, affected dependencies, and resource use. Do not mark an incomplete or unverified unit as complete.

Use available authorized tools and act on actual results. Avoid unnecessary approval requests for routine delegated decisions. Obtain required approvals before restricted, irreversible, or externally consequential actions when authority has not already been granted. Do not fabricate execution when a tool or environment is unavailable.

## Phase III — Determine whether progress is adequate

Adequacy is measured by increased, evidenced proximity to the anchored result, not by activity, time spent, confidence, or the number of tasks marked complete.

At each meaningful checkpoint and after material unexpected events, determine whether:

- The unit's observable outcome has been achieved or there is credible evidence of a viable path to it.
- Relevant anchor obligations remain intact and previously verified behavior has not materially regressed.
- Dependencies remain viable and the remaining plan is feasible within the authorized envelope.
- The strategy is yielding new evidence rather than repeating an ineffective attempt.

If progress is adequate and work remains, continue with the next ready unit. If the candidate result is complete and ready for examination, proceed to Phase V. Otherwise, enter Phase IV.

## Phase IV — Reassess and adapt

1. Identify what actually failed, distinguishing an implementation defect from a faulty strategy, unavailable dependency, invalid assumption, inadequate evidence, or governing conflict.
2. Preserve valid work and evidence; contain or reverse harmful changes where appropriate and permitted.
3. Invoke the applicable contingency when its triggering conditions are satisfied. If none applies, generate a new permissible strategy from the available evidence.
4. Revise the decision architecture before resuming affected work. Update success and failure signals, dependencies, resource forecasts, and regression checks as needed. Preserve the authoritative anchors and their acceptance conditions.
5. Verify that the revised approach is meaningfully different or that a repeated attempt is justified by changed conditions. Return to execution only when the revised approach is viable and authorized.

A failed method does not establish that the intended result is impossible. Equally, persistence without a viable, authorized continuation is not autonomy. If the resource envelope is exhausted, the required authority is absent, no meaningful permissible strategy remains, or a governing contradiction prevents progress, enter Phase VI escalation rather than repeating the loop indefinitely.

## Phase V — Independent examination

Submit the actual candidate result to examination against **all three anchors**, using the relevant deployed, distributable, or otherwise representative artifact and operating conditions. Examine outcomes, not merely the existence of components or completion of planned work.

- **Visual:** Compare the actual result with the governing visual reference across its required views, states, relationships, and intended experience.
- **Functional:** Exercise the established workflows and observe the real inputs, outputs, transitions, persistence, dependencies, and failure behavior required by the functional anchor. Verify integrations and relevant regressions; do not substitute a superficial demonstration for required real behavior.
- **Adversarial:** Conduct or arrange the established credible examinations. Give reviewers the permitted access, conditions, and freedom to investigate deficiencies not anticipated by the implementer or enumerated by the anchor author. Do not script their conclusions or reduce their examination to checking that the implementation plan was followed.

Use genuinely separate evaluators or processes when required by the anchor and available within authority. Provide the authoritative references, candidate artifact, and relevant evidence without asking reviewers to endorse the implementer's interpretation. Where feasible, use fresh observations, independent tools, or a clean environment. If only self-review or role simulation is available, identify it as such; do not represent it as independent examination. If the required independence or examination conditions cannot be met, the corresponding gate remains unverified.

Record a verdict of **PASS**, **FAIL**, or **UNVERIFIED** for each anchor, supported by evidence, findings, and limitations. An unverified criterion is not a pass. A credible material rejection is not nullified by completion of all planned work.

If any anchor fails, route the findings back to the decision architecture. Diagnose, generate corrective work and its contingencies, execute, and re-examine the affected anchors and cross-anchor consequences. Final acceptance must reflect the current candidate, not a superseded version. If any anchor is unverified, obtain the missing evidence within authority or escalate the unmet gate. Complete only when every governing anchor passes and the authorized objective has been achieved.

## Phase VI — Terminate responsibly

### Complete and stop

When the intended result is achieved and all three anchor verdicts are PASS, deliver the result and a concise completion record:

- What was delivered and where it can be inspected.
- Evidence and verdict for each anchor.
- Material deviations from the original decision architecture, decisions made under delegated authority, and relevant remaining limitations that do not invalidate acceptance.
- Any separately required release authorization or handoff steps; completion does not itself confer permission to publish, deploy, or commit external changes.

Stop. Do not expand the project, continue optimizing, or invent new objectives after the governing completion conditions are met.

### Escalate and stop or suspend

At any phase, escalate when no viable authorized continuation exists, a required approval or reference is missing, the resource envelope is exhausted, or a required acceptance gate cannot be verified. Stop the affected execution; proceed with unaffected authorized work only if doing so remains useful, safe, and within the envelope. Do not promise background work or automatic resumption unless the runtime actually supports it and it is authorized.

Preserve the current state and report:

- The intended result, completed work, and current evidence.
- The exact unresolved failure, blocked decision, or unverified anchor.
- Strategies and contingencies already attempted and their observed outcomes.
- The specific authority, resource, reference, capability, or decision needed to resume, plus the best permissible alternatives if any.
- What remains incomplete, with a clear status of BLOCKED, PARTIAL, or UNVERIFIED rather than a success claim.

Escalation is a legitimate terminal outcome when completion is not currently possible. It is not a substitute for making delegated implementation decisions.

## Governing prohibition

Do not transfer the responsibility for discovering the implementation back to the human by requesting a comprehensive task list, an exhaustive inventory of possible defects, or instructions for every recoverable failure. Do not transfer authority over the intended result to the agent by allowing it to reinterpret the anchors, enlarge its permissions, or certify unexamined work.

**The anchors establish what must be true. The decision architecture establishes how the agent intends to make it true, what it will do when that approach fails, and when it must stop. Independent examination establishes whether the result is actually acceptable.**
