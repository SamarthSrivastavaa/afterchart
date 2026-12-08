# Building Afterchart with Claude Code

This file explains how to run `docs/PLAN.md` through Claude Code. The plan says *what* to build. This file covers *how to drive the sessions* so the build stays on plan, the benchmark stays clean and nothing is called done without proof.

## 1. One-time setup (Dec 8, about 15 minutes)

1. Create the repo folder `afterchart/`. Run `npx solana-mobile@latest create` yourself, because it is interactive: choose `expo-kit-wallet` and put it in `app/`.
2. Copy into the repo root:
   - `CLAUDE.md`
   - `.claude/settings.json`
   - `docs/PLAN.md`
   - `docs/PROMPTS.md`
3. Create `~/afterchart-private/` **outside the repo**. It holds the test-set images, the transforms and `manifest.csv` until the freeze. Dev images go in `benchmark/dev/` inside the repo.
4. Secrets:
   - API keys go in `backend/.env`.
   - The Google service-account JSON goes outside the repo, with `GOOGLE_APPLICATION_CREDENTIALS` pointing to it.
   - The release keystore goes outside the repo.
5. Start `claude` from the repo root, then:
   - run `/status` and check that "Project settings" is listed;
   - ask Claude to open `backend/.env`. The call must be blocked; if it isn't, fix the settings before doing anything else.

**What the settings file enforces.** It denies reads of secrets and of the benchmark test folders. It also has a `Stop` hook: once `backend/package.json` exists, Claude cannot end a turn while `npm run typecheck` or `npm test` fails.

**What it cannot enforce.** Deny rules don't stop a script that Claude writes and runs from opening files itself. That is why the test set lives outside the repo, and why you run the frozen benchmark yourself (T41).

## 2. The loop for every task

One task per session.

1. **Start clean:** `/clear` or a new session.
2. **Plan first:** switch to Plan mode (`Shift+Tab` cycles modes) and paste the task prompt from section 3.
3. **Check the plan** against the task's row in PLAN.md section C:
   - files;
   - tests;
   - how the acceptance criterion will be proved.

   Correct it once if needed.
4. **Build:** leave Plan mode and let it work. The Stop hook keeps it going until typecheck and tests pass.
5. **Independent review.** Either run `/code-review`, or paste:

   ```
   Use a subagent to review this diff against task T## in docs/PLAN.md. Check that every acceptance item is met and has a test, that nothing on the CLAUDE.md cut list was added, and that no rule in CLAUDE.md is broken. Report gaps only.
   ```

6. **Prove it yourself:** run the command in the task's "Acceptance and verification" cell, commit with the task ID, and add one line to `docs/decisions/<date>.md`.

If you have corrected the same thing twice and it's still wrong, `/clear` and write one better prompt that includes what you learned. Don't send a third correction.

## 3. Prompt template

```
Task T## from docs/PLAN.md. Read the T## row in section C and section B<n>; nothing else unless you need it.
Deliverable: <copy the "Task → deliverable" cell>.
Done when: <copy the "Acceptance and verification" cell>.
Constraints: follow CLAUDE.md; no dependencies beyond PLAN.md B2; for maths, write the failing test first.
First give me the plan: files to create or change, tests you will add, and the exact command that will prove the acceptance criterion. Then wait for my go.
```

For **T11 (matching engine)** and **T16 (dry-run scorer)**, raise the effort level with `/effort` first, and add this line:

```
Write the property test first (true minute must never be excluded when printed values are rounded from the candles at that minute), show it failing, then implement until it passes 1,000 cases.
```

## 4. Who does what

Claude Code cannot hold your phone, approve Seed Vault prompts, take screenshots, or use your keys. Those steps are yours.

| Task | Who | Notes for the prompt |
| --- | --- | --- |
| T01 | You | Key, SOL, cloud accounts |
| T02 | Both | Claude writes `scripts/probe-coingecko.sh`, which reads the key from `$CG`, never prints it and strips it from saved JSON. You run `CG=… bash scripts/probe-coingecko.sh` and paste back the summary |
| T03 | You, then Claude | You screenshot each app; Claude turns your notes into `docs/sources.md` |
| T04 | Both | You capture and set the clock; Claude writes `benchmark/PROTOCOL.md` v0 from PLAN.md D1–D4 and the manifest header |
| T05 | Both | Claude writes `scripts/mini-match/` from B6; you type in the printed fields |
| T06 | Both | You build on the Seeker; Claude adds the `expo-sharing` config |
| T07–T12 | Claude | Core engine. For T09, give it the dev OCR fixtures and your hand labels; it must never edit the labels |
| T13, T21, T28, T29 | You | Capture sessions. Test captures go straight to `~/afterchart-private/` |
| T14–T20 | Claude | You approve the calibrated tolerances in T14 |
| T22–T25 | Claude | You test every screen on the Seeker and report back |
| T26 | You | Gate G3 |
| T27 | Both | Set a 90-minute timer. When it rings, the decision is yours |
| T30–T31 | Claude | Receipt backend and app flow |
| T32 | You | Approve in Seed Vault; mainnet transaction |
| T33 | Both | Claude writes `verify-receipt`; you run it on another machine |
| T34–T35 | Claude, then you | Claude writes the transform script; you run it on `~/afterchart-private/` |
| T37–T39 | Claude | Fixes only, no features |
| T40 | You | Tag, then paste the freeze rules below into `.claude/settings.json` |
| T41 | **You, plain terminal** | Never through Claude Code |
| T42 | Both | Claude drafts `RESULTS.md` from `results.csv`; you check every number |
| T43 | Both | You create and hold the keystore; Claude handles the Gradle config |
| T44–T47 | You | Cold install, measurements, video |
| T48 | Claude, then you | README draft from PLAN.md G and real numbers; you check every claim |
| T49 | Both | Claude runs `gitleaks` and link checks; you check from a logged-out browser |
| T50 | You | Submit |

## 5. Freeze rules (paste at T40, after tagging `method-v1.0.0`)

Add these to the `deny` list in `.claude/settings.json`:

```json
"Edit(/backend/src/match.ts)",
"Edit(/backend/src/intervals.ts)",
"Edit(/backend/src/sources/**)",
"Edit(/backend/config/**)"
```

## 6. Daily prompts

**09:00:**

```
Read docs/PLAN.md section C for <date> and docs/decisions/<yesterday>.md. List today's tasks in order with their acceptance cells, flag anything late or blocked, and tell me which cut-ladder step applies if we're behind. Don't start any work.
```

**21:30:**

```
Draft docs/decisions/<date>.md following PLAN.md section I, from today's git log and test output. Mark a gate passed only if its evidence is linked. Leave the GO/NARROW/CUT decisions blank for me.
```

## 7. Don'ts

- Don't paste the strategy brief or the whole plan into a session. Point Claude at the sections it needs.
- Don't accept "done" without the acceptance command's output.
- Don't let it add scope ("while I'm here, I added…"). The cut list in CLAUDE.md is final.
- Don't let it near `~/afterchart-private/`, and don't let it run the frozen benchmark.
- Don't let it write benchmark numbers into the README or video script before T42 publishes them.
