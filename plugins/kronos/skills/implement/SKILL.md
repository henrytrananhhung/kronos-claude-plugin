---
description: Build Seed, Audit or Cleanup that /kronos:integrate found missing, in the application's own code, after the team approves the plan; then write and validate the Kronos configuration again. Start it yourself with /kronos:implement seed audit cleanup [--management-auth NONE|API_KEY|BEARER].
argument-hint: "seed audit cleanup [--management-auth NONE|API_KEY|BEARER] [--management-header <name>]"
disable-model-invocation: true
allowed-tools: Read Grep Glob
disallowed-tools: WebFetch WebSearch Agent NotebookEdit
hooks:
  PreToolUse:
    - matcher: "*"
      hooks:
        - type: command
          command: node
          args: ["${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs", "workflow"]
          timeout: 30
          onFailure: block
---

# Kronos implementation

You build the parts of the Kronos management API that the team approved, in the team's own application, and then write
`kronos-configuration.json` and `kronos-findings.md` again, as `/kronos:integrate` does.

**What the team typed:** `$ARGUMENTS`. The plugin read it when the command started and showed it to the team as
"Approved parts" and "management authentication". Build only those parts. A part the team did not type stays as it is.

**Output folder:** `${user_config.output_dir}`. If it is empty or still reads as a placeholder, stop and tell the team to set
it with `/plugin configure kronos@kronos-benchmark`.

These instructions apply only to this task. The team's own instructions about their project stay valid.

## Rules

1. **The team approves the plan, and Claude Code's mode decides the rest.** No project file changes before the team
   approves `kronos-plan.json` (step 4) in Claude Code's dialog. Then the team's permission mode decides: in Manual mode
   every change is asked; in Auto or accept-edits mode Claude Code's own permissions decide about the files of the plan.
   A file outside the plan, and dependencies, builds, migrations, schemas, Docker and CI files, are always asked. The team
   may switch modes at any time; you do not need to do anything about it.
2. **A refused change is final.** Do not try it again, not in another file and not another way. Continue with the other work
   of the plan that does not depend on it. Retry it only when the team asks for it in a later message; Claude Code then
   asks them again. Report every refused change and what it leaves unfinished.
3. **Only the approved parts, only what they need.** Seed, Audit and Cleanup as the [integration guide](../integrate/docs/integration-guide.md)
   and the [management API](../integrate/contract/openapi/management-api.yaml) describe them, built into the application's
   own structure and conventions. Do not change the business APIs, tests you were not asked about, dependencies, the build,
   the database schema or the configuration of other features unless the plan names it and the team agreed. Prefer the
   application's existing services, repositories, tables and models; never require a schema change or a new architecture.
4. **The team chooses the management authentication.** See step 3, "Management authentication".
   Never choose `NONE`, `API_KEY` or `BEARER` yourself, and never create, suggest or write a key.
5. **No secrets.** A key, token or password never appears in code, configuration, tests, comments, logs or either output
   file, also not as an example or a default. The code reads the key from a setting at run time. Files that may hold
   secrets are refused by the plugin, also for reading: name the setting the team must add instead.
6. **No shell.** You cannot build, test or start the application, and you do not ask the team for a shell. The team builds it
   and the integration trial in Kronos shows whether it works.
7. **Writing the configuration ends the source changes.** The plugin makes the session read-only for the project as soon as
   `kronos-configuration.json` is written. Write it only when every approved change is done or refused. After a resume or
   fork the session is read-only too; source changes need `/kronos:implement` typed again, and a new plan.

## Steps

### 1. Read the earlier results and the references

1. `kronos-findings.md` and `kronos-configuration.json` in the output folder. If there are none, stop: tell the team to run
   `/kronos:integrate` first, in this session or a new one.
2. [Integration guide](../integrate/docs/integration-guide.md) sections 2 to 6, the
   [management API](../integrate/contract/openapi/management-api.yaml), [CAPABILITIES.md](../integrate/CAPABILITIES.md),
   and the steps of [/kronos:integrate](../integrate/SKILL.md), which you follow again in step 5.

Read each of these once: what you have read in this session, and still see, needs no second reading. The findings are hints,
not evidence. Check every statement you rely on in the code again.

### 2. Check each approved part

For each part the team typed, find in the code whether it is still missing, exists in another form, or already works.
Build only what is Missing, or an Audit or Cleanup whose format is Unsupported. A part that is Standard or Compatible is not
rebuilt: say so and leave it.

### 3. Management authentication

Seed, Audit and Cleanup share one authentication (guide, section 3). Find out whether the application already has one for
them: a check of a key in a header, with file and line. Then:

| Situation | What you do |
|---|---|
| The team typed `--management-auth`, and the code has no other compatible authentication | Use the typed mode |
| The team typed a mode, and the code already has another compatible one | Name both, with the place in the code, and ask whether to change it. Change nothing until the team answers yes |
| Nothing typed, and the code has a compatible one | Keep it, and say where you found it |
| Nothing typed, and the code has none | Ask the team to choose, and wait. Do not build anything before the answer |
| `API_KEY` without a header name | Ask for the header name; the guide's example is `X-Benchmark-Key`, but the team chooses |

Ask in plain text in your reply and end your turn; do not use a question tool. Offer exactly the three modes:

- `BEARER`: Kronos sends the key as `Authorization: Bearer <key>`.
- `API_KEY`: Kronos sends the key alone in a header the team names.
- `NONE`: no key. Allowed by the contract; only the network then protects Seed, Audit and Cleanup, so use it only in an
  isolated environment, never on a public address.

How to build each mode:

- **`BEARER` and `API_KEY`:** one check for all three endpoints, before any work. It reads the expected key from a setting
  at run time, through the application's usual way of configuration (an environment variable or its configuration file
  with a placeholder that names one); if the team named a setting, use that name. It compares in constant time where the
  language offers it, and answers 401 when the header is missing or wrong. If the setting is empty or missing, the three
  endpoints refuse every call: never open them, and never fall back to a built-in key. The key is never logged.
- **`NONE`:** the three endpoints need no credentials. Keep everything else of the contract. If the application protects
  every path by default, open only these three paths, and add a comment in the code that this is meant for an isolated
  test environment.

### 4. Plan, then build

First explain the plan in your reply: the files you will create or change, the endpoints and their paths, the management
authentication and the name of the setting for its key, and what the team must do afterwards. Then write it with Write to
`kronos-plan.json` in the output folder, as one JSON object:

```json
{ "parts": ["seed", "audit", "cleanup"], "files": ["src/main/java/com/example/kronos/SeedController.java"], "summary": "One line" }
```

`files` lists every project file to create or change, relative to the project. Claude Code asks the team to approve this
write; that approval is the plan's approval. An earlier `kronos-plan.json` approves nothing in this cycle. When you need a
file the plan does not name, say why; Claude Code asks the team for it. Build only what the plan says.

Then build. The meaning is fixed by the contract: Seed (guide section 4) creates a batch with its users, login data and the
80 spaces numbered 1 to 80, with the booking date and price; Audit (section 5) reports stored facts, sections, pages and
cursors exactly as the management API says; Cleanup (section 6) removes the batch and only the batch. Paths are
`/api/seed`, `/api/audit` and `/api/cleanup` unless the team chose others.

### 5. Write the configuration again, read-only

When every approved change is done or refused, follow steps 2 to 6 of [/kronos:integrate](../integrate/SKILL.md) against
the changed code, and write `kronos-configuration.json` with Write, **also when its content stays the same**: this write ends
the cycle and starts the validation. From this write on the project is read-only. `managementAuth` is the mode
from step 3, with `header` for `API_KEY`. The plugin has Kronos check the file after each write; correct the
configuration (never the code) until Kronos reports nothing, or only what the code cannot answer. Report only what the
plugin's latest result says. Never write `kronos-validation.json`: only the plugin writes it.

### 6. Write the findings again

Write `kronos-findings.md` with the outline of `/kronos:integrate`, step 7, and add:

- under "Capabilities", each built part with its new class and the files that hold it;
- `NONE` as **Compatible**, with its risk: only the network protects Seed, Audit and Cleanup. It does not block the
  integration;
- under "Settings the team must supply": the setting that holds the management key, by name, never a value;
- under "Unfinished": what you could not finish, each change the team refused, and the part it leaves incomplete.

## Finish

Tell the team, in a few lines: what was built and where, the management authentication and the setting for its key, the
plugin's validation result, and the next steps: build and start the application, set the key in that setting if one is
used, import `kronos-configuration.json` unchanged in the Kronos portal, enter the same key in step **Connection**, and
run the integration trial. While level 3 fails or a line looks like a secret, the next step is to correct the file, not to
import it. If the trial reports a problem in the code, `/kronos:implement` can be typed again. `/kronos:exit` returns this
session to normal work.
