# Grok Bot setup and working process

## Verified platform fit

Grok Bot supports persistent named Bots with roles, shared files, and collaboration. Its official documentation describes a shared cloud computer, so role prompts and Git worktrees separate work but do not provide security isolation. Follow the current interface if labels change. Sources checked 16 September 2026: https://docs.x.ai/grok-bot/overview and https://docs.x.ai/grok-bot/computer-and-apps.

## Create the team

1. Sign into Grok Bot. Choose New or Cmd/Ctrl+N, then Create new agent. Open Bot actions and Edit Profile to name the first Bot RG Coordinator. Put the durable boundaries from AGENTS.md into its description. Upload or place this package in its working project folder. This creation sequence is documented at https://docs.x.ai/grok-bot/bots.
2. Send START_HERE_PROMPT.md. Have the coordinator record the actual project path, available tools, runtime, repository permissions, and gaps. Do not assume a package upload automatically extracts or executes anything.
3. Give the team a private Git repository and a dedicated development environment. Create a separate staging environment later. Keep production credentials out of the shared Bot computer. Use short-lived deployment identities issued by CI and a protected production environment.
4. Use Settings then Plugins for available connectors, authenticating through the secure product flow. Connect only what this project needs. Browser or terminal access may be used where the account supports it; never bypass an access restriction. Do not paste passwords or one-time codes into prompts.
5. Create RG Product, RG Architect, RG Security, and RG QA first. Then activate RG Backend, RG Edge, RG Design, RG RCC, RG Teacher, RG Parent, RG Website, RG Integrations, RG DevOps, RG Analytics, and RG Release when their inputs are ready. These are 16 logical roles, not a requirement for 16 simultaneous paid sessions.
6. Give each specialist its agents file, AGENTS.md, and the relevant specs. Ask it to name the files and revision it actually read. Keep changing facts in Git; Bot memory is supplemental.
7. Put the coordinator and active owners in a project group conversation where supported. Keep task assignments and handoff evidence in files even when messages are used. Official collaboration documentation: https://docs.x.ai/grok-bot/chat-and-collaboration.
8. Run at most three implementation tasks in parallel initially. Assign nonoverlapping files, independent ports, isolated test databases, and separate Git branches or worktrees. One integrator owns the main branch, shared lockfile, contracts, and migrations.

## Permissions and boundaries

Allow autonomous reading, planning, synthetic-data coding, local testing, and preparing reviewable pull requests within the project. Permit staging deployments only within a preapproved account, budget, and environment. Require explicit release-owner approval for production deployment, real family messaging, real student-data imports, destructive operations, and live hardware actuation. These boundaries are proposed project controls; they are not a claim that prompts enforce platform permissions.

Enforce controls using repository protection, CI environment approval, cloud IAM, restricted network routes, test SMS credentials, and absent production device credentials. All Bots share the computer, sessions, and credentials. Do not assume a read-only Bot description prevents a shell from using credentials placed there. Platform approval guidance: https://docs.x.ai/grok-bot/approvals-security-and-privacy.

## Daily engineering cycle

The coordinator reads the backlog and chooses a task with satisfied dependencies. The assignee reads current contracts, makes a small change, runs relevant tests, and saves a handoff. A different reviewer checks evidence and failure paths. The coordinator integrates through CI, updates traceability and the demo script, and assigns the next task. Failed review returns to the original owner; reviewers do not silently widen scope.

Require one daily status artifact listing completed requirement IDs, actual test results, blockers, decisions, estimated remaining work, and the next runnable demonstration. Stop a looping task after two materially identical failed approaches; record logs and ask for a bounded decision instead of spending indefinitely. Configure usage alerts and a user-approved spending cap; do not invent a provider price or assume all roles run without usage costs.

## If the account cannot run several Bots

Use one coding Bot with these role prompts sequentially and maintain the same artifact handoffs. A second review session improves separation but is still not an independent human certification. Grok Build is a separately documented coding agent option, not a prerequisite and not a synonym for Grok Bot: https://docs.x.ai/build/overview. Do not invent an agent import API, orchestration YAML schema, or command-line flags. The included roster JSON is a checklist for creating profiles.
