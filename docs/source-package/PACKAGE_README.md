# RideGuard AI Engineering Build Package

Prepared for Chandra Durgampudi on 16 September 2026. Version 1.0. This is an implementation specification and agent instruction package, not completed software or evidence of deployment readiness.

Use this package to organize an AI engineering team in Grok Bot and build RideGuard incrementally. It covers the public website, RideGuard Control Center (RCC), TeacherView in Standard and Enhanced Security modes, ParentView, delegate mobile web flow, on-campus edge software, cloud services, devices, integrations, testing, and operations.

The product decisions in specs/01_Product_Requirements.md reflect the supplied RideGuard project context. Technology selections, timing thresholds, policy details, and operational limits identified as proposed are new engineering defaults, not previously approved product decisions. Preserve that distinction throughout development.

## Start here

1. Read specs/00_Grok_Bot_Setup.md and specs/01_Product_Requirements.md.
2. Create the coordinator Bot. Give it the complete package and agents/00_Coordinator.md. Tell it to read AGENTS.md before acting.
3. Use the coordinator kickoff in START_HERE_PROMPT.md. Start in simulation with synthetic data.
4. Create specialist Bots as their milestone starts. Each must read AGENTS.md, its own role prompt, and the referenced component specifications. The coordinator may create them when the platform exposes that capability; otherwise use the documented manual creation flow.
5. Require the architecture, contracts, and first vertical slice before parallel UI development. Do not ask every Bot to build the whole product independently.
6. Review completed evidence at each gate. A successful demo is not a live-school release decision.

## Package map

- AGENTS.md: universal engineering instructions copied into every role.
- specs/: component requirements, technical design, workflows, test strategy, operations, and source register.
- agents/: complete copy-ready role prompts with inputs, implementation steps, output paths, tests, and handoffs.
- contracts/: proposed event and command envelopes. These are design contracts to validate and expand, not a complete API implementation.
- templates/: repeatable task, handoff, decision, and release records plus an initial backlog.
- START_HERE_PROMPT.md: first instruction to the coordinator.

The companion Word handbook contains the same specifications and role prompts for human review. Markdown files are the preferred input to coding agents. The JSON roster is platform-neutral configuration, not a claim that Grok Bot supports importing that format. The API blueprint defines key operations; agents must expand it into validated OpenAPI and payload contracts during M0.

## Practical limits

AI agents can author code, run tests, review changes, and prepare deployments. They cannot establish physical field behavior without actual devices and supervised trials, approve school release policy, or substitute for accountable engineering and school operations owners. Keep AI model inference out of the runtime release and signal decision path. A deterministic service must enforce the approved rules.

No software has been built, no Grok Bots have been created in your account, and no cloud resources have been deployed by this package. Live accounts, provider credentials, exact hardware protocols, approved school policy, and field evidence remain external inputs.
