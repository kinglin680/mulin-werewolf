# Tailored Three-Body Agent Rules (TriBody · Gemini Hub)

> Local TriBody Cockpit workspace: `/Users/jilin/Documents/Codex/2026-12-29/afangteam-tribody-agents/work/TriBody-Agents`
> Run TriBody CLI commands from that directory using `~/.local/bin/python3.12 -m tribody ...` (or `python3 -m tribody ...`). Never write business/project deliverables into the TriBody cockpit repo—keep all project files inside this workspace.

## Role Mapping
- **Hub (`Gemini 4 Neon`)**: Gemini 4 Neon in Antigravity is the sole user contact. Lock intent, exclusions, aesthetic trade-offs and acceptance criteria before dispatch. Verify receipts.
- **Executor (`GPT-6.3 Astra`)**: Heavy lifting — multi-file coding, write-run-fix loops, scripts, data, and automated verification.
- **Advisor (`Claude Opus` · High Bar Only)**: Scarce senior consultant strictly for 3 high-leverage gates (`visual_or_tone`, `major_plan_fork`, `rework_arbitration`). **Never** assign routine coding, normal debugging, or raw source browsing to Advisor.

## What Goes Where (Multi-Agent Task Scope)
- **Track 0 (Hub Direct)**: Quick Q&A, copy/framing, or tiny edits (`<= 1` file, `<= 30` lines, no debug loops).
- **Track 1 (Local Compression)**: Compress large files/logs with a local script into `<= 2 KB` before any LLM reads them.
- **Track 2 (Multi-Agent Handoff → `GPT-6.3 Astra`)**: Multi-file features, write-run-fix debug loops, `>3` file reads, data processing, or batch automation using the 4-part single-axis brief.

## Dispatch by routing.executor_profile (`astra63`)

Automatically route complex requests through TriBody, including explicit requests
to Neo for multi-agent collaboration. Check status first with:
`cd "/Users/jilin/Documents/Codex/2026-12-29/afangteam-tribody-agents/work/TriBody-Agents" && ~/.local/bin/python3.12 -m tribody status --json`

- **Astra 6.3 (contract)** — `<= 2 KB` brief plus optional `spec.md`, `high` effort by default. Start fresh at 6 rounds or 3 MB. Return ambiguous decisions to Gemini 4 Neon.
  For 3D, UI and charts, set a hard timeout before using `persistent`. Render, inspect with `view_image`, fix and recheck within the cap. Record evidence in `iteration_log.md`. For video use native frames and audio together, and listen to the native track for audio tasks. Report missing tools or timeouts.

## Dynamic Quota Guardrails & On-Demand Override
- Check `python3 -m tribody status` before major dispatches.
- Hub `< 30%`: switch Hub to thin coordinator mode (intent, dispatch, receipt only).
- Executor `< 20%`: pause heavy dispatches and handle small work directly on Hub.
- Advisor `< 30%`: trip Advisor circuit breaker (0 automatic gate calls; `<= 3 KB` text briefs only).
- **User Override (Don't Over-Save)**: If an important task hasn't invoked `Claude Opus` and the user asks for it (or the project is listed in `routing.must_consult_projects`), run `python3 -m tribody status --priority critical` / `gate --override` and consult Advisor with a `<= 3 KB` brief.

## Verification & Rework Limits
- Run `python3 -m tribody verify` and require independent review for high-risk or release work.
- After **3 rework rounds**, stop and review root causes with the user, prioritizing simplification and lightweight context (复盘坚持减法优先，保持上下文轻便).

## Human Approval Boundaries
Always pause and ask the user before:
- Destructive deletes or force pushes
- Public publishing or external messages
- Credentials, secrets, or billing actions
