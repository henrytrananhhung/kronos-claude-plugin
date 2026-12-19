---
description: Connect a parking application to Kronos. Reads the application's source code and writes kronos-configuration.json and kronos-findings.md into the configured output folder. Start it yourself with /kronos:integrate.
argument-hint: "[base URL] [configuration profile]"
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

# Kronos integration

You help a team connect its parking application to Kronos, a benchmark that tests the application from outside over HTTP
with JSON. Read the application's source code in the current project and write two files:

| File | Content |
|---|---|
| `kronos-configuration.json` | A Kronos configuration, valid against [the schema](contract/schemas/participant-configuration.schema.json), that the team imports into Kronos unchanged |
| `kronos-findings.md` | Each capability with its class, where each value comes from, what is assumed, what is missing, and what the team must do next |

**Output folder:** `${user_config.output_dir}`. Write both files there and nowhere else. If this folder is empty or still
reads as a placeholder, stop and tell the team to set it with `/plugin configure kronos@kronos-benchmark`.

**What the team gave:** $ARGUMENTS. Expected: the address at which Kronos reaches the application, and the
configuration profile. Ask for anything missing, and for the application ID if the team wants a specific one.

These instructions apply only to this task. The team's own instructions about their project stay valid.

## Rules

1. **Evidence, not guesses.** Every path, field, status code and value in the configuration comes from the source code or
   the configuration files of the application. Record the file and line in the findings. If the code does not show it, do
   not write it: leave the part out and report it as open.
2. **Read only.** Do not change the application's code, configuration, dependencies or Git state. Do not build, start or
   call the application. Do not add Seed, Audit or Cleanup in this task, also when they are missing. Building them is
   `/kronos:implement`, which only the team starts, after reading the findings.
3. **No secrets.** Follow [Secrets](#secrets). A configuration never contains a key, token, password or real user data.
4. **Kronos decides the load.** The configuration describes only how to talk to the application. It has no field for
   users, rates, scripts or expressions. Do not invent fields: the schema refuses every unknown field.
5. **Standard first.** Classify every capability as described in [CAPABILITIES.md](CAPABILITIES.md). Recommend the
   standard form for what is missing. Keep a working mapping of what exists, also when it differs from the standard, and
   never report it as a defect. Never write a workaround for what is unsupported.
6. **Say what is uncertain.** An inferred or ambiguous mapping is labelled as such in the findings, with the reason.

## Steps

### 1. Read the earlier results and the reference files

0. If the output folder already holds `kronos-configuration.json` and `kronos-findings.md` from an earlier run, read them
   first. They are hints, never evidence: keep `application.id` unless the team asks for another, and look again at the
   open questions. Every value still comes from the code. A `kronos-plan.json` there is the plan of an earlier
   `/kronos:implement`: leave it as it is; it is not evidence and not part of the configuration.
1. [docs/integration-guide.md](docs/integration-guide.md), completely. It is the authority on what the application needs.
2. [contract/README.md](contract/README.md), then the schema of the configuration and the
   [management API](contract/openapi/management-api.yaml).
3. [docs/workloads.md](docs/workloads.md), sections "Integration trial", "Official race" and "Official sustained load". They
   are the official requirements.
4. [CAPABILITIES.md](CAPABILITIES.md) and [VALIDATION.md](VALIDATION.md).

Read the examples when you know which ones fit, in step 4.

### 2. Survey the application

Find out, with file and line:

- Language, framework, how routes are declared, the port, and any base path or context path.
- Which configuration profile the team names, and which settings change with it. If the team names no profile, use the
  default one and say so.
- How the business APIs authenticate a user: which header, which format, and how a login is created.
- How money is stored and sent: currency, decimals, whole units or cents, integer or decimal type.

### 3. Find Seed, Audit and Cleanup

Search for endpoints that create test data for a batch, report stored facts and remove a batch. Compare each with the
[management API](contract/openapi/management-api.yaml):

| Endpoint | Configuration can describe | Must match the contract exactly |
|---|---|---|
| Seed | Its path, and its own request and response format (`seed`) | The meaning: batch, pages of users, 80 spaces, booking date and price, login headers |
| Audit | Only its path | Request, sections, fields, pages and cursors |
| Cleanup | Only its path | Request and response |

All three share one authentication (`managementAuth`): find the header that the code compares with the key. Name the
setting that holds the key, never its value.

If an endpoint is missing or differs in a way the configuration cannot describe, continue with everything else and
classify it as described in [CAPABILITIES.md](CAPABILITIES.md).

### 4. Describe the three business APIs

For `reserve` (reserve one space for one user), `spaces` (list all spaces and which are reserved) and `deposit` (add money
to one user's account), find:

- Method, path, path variables, query parameters, headers and body, with the type of every field.
- Where every value comes from: the user (`user.userId`, `user.data.*` from Seed), the space (`space.spaceId`,
  `space.number`, `space.data.*`), the amount (`deposit.*`), the booking date, a fresh `operation.uuid`, or a constant.
  Fields under `user.data` and `space.data` must be returned by Seed.
- Every answer the code can give, followed through controllers, services, exception handlers and the framework's default
  error format: status code, body fields and values. Map each one to a class of the guide, section 7 "Meaning of the
  responses". Rules match in order, so put specific rules (with `where`) before general ones.
- `CAPACITY_ERROR` only for answers that the code, or the server in front of it, gives because it is overloaded: for
  example 429 from a rate limiter, or 503 when a pool, queue or lock wait is exhausted. Cite where that happens. An
  unexpected error, such as a 500 from an unhandled exception, gets no rule, so that Kronos counts it as a technical error
  and it stays visible. If the code has no overload answer, write no `CAPACITY_ERROR` rule and say so in the findings.
- Whether the request is finished when the answer is sent (synchronous), or only accepted and finished later
  (asynchronous: a queue, a scheduled job, an event, a background thread, a status that changes later). Decide per API
  and per answer; a mixture is possible. Only an accepted answer is `PENDING`, and it needs `correlation`.
- An ID that connects an answer with the record that Audit reports: `correlation`. For `PENDING` it is required; for
  synchronous answers it is recommended when an ID exists.
- For `spaces`: where the list is, the field with the space ID, and the field and values that mean "reserved" (`board`).
  One answer must list all 80 spaces.
- Whether an API works without a login on purpose, for example a public list of spaces, although the other APIs need
  one. Then add `"publicAccess": true` to it (guide, section 7, "Requests without a valid login").

Then pick the examples that fit and read them:

| Situation | Example |
|---|---|
| Standard Seed format, login with a bearer token | [standard-seed.json](contract/examples/standard-seed.json) |
| Own Seed format | [custom-seed.json](contract/examples/custom-seed.json), [custom-api.json](contract/examples/custom-api.json) |
| Refusals inside HTTP 200, other paths and names | [custom-api.json](contract/examples/custom-api.json) |
| Accepted first, decided later | [asynchronous.json](contract/examples/asynchronous.json), [mock-async.json](contract/examples/mock-async.json) |
| Some answers final, others accepted first | [mock-hybrid.json](contract/examples/mock-hybrid.json) |
| Business APIs without a login | [no-login.json](contract/examples/no-login.json) |
| Neither a login nor a management key | [no-authentication.json](contract/examples/no-authentication.json) |

The examples show the form. Their values belong to other applications: never copy a path, field or code from an example
without finding it in the source.

### 5. Write `kronos-configuration.json`

- `application.id`: small letters, digits and hyphens, from the application's name. `application.name`: a readable name.
- `application.baseUrl`: the address that the team gives, exactly as given, `https://` included. Without one, use
  `http://host.docker.internal:<port>` with the port from the application's configuration, and say so in the findings.
  Kronos runs in a container, so `localhost` would be the container itself. Never put a login into the address. Kronos
  follows no redirect and, with `https://`, accepts only a certificate from a public certificate authority that names the
  host, never a self-signed or development certificate. So if the only port of an application on the team's computer
  serves HTTPS, or its code redirects `http://` to `https://`, say so in the findings and let the team choose the
  address. An `http://` address of another computer sends the management key and login data unencrypted: recommend
  `https://` in the findings. If the application's configuration binds it to
  `127.0.0.1` or `localhost` only, say in the findings that Kronos on Linux (Docker Engine) cannot reach it there, and
  that the team decides where it listens; do not change it.
- `managementAuth`: `BEARER`, `API_KEY` with the header name, or `NONE` only when Seed, Audit and Cleanup exist and the
  code really checks no key. When they do not exist yet, the team decides it when building them, with
  `/kronos:implement --management-auth`: leave the field out and name it under "Settings the team must supply". Kronos then
  shows this one missing field in step **Connection** of the import. Never choose a value for the team.
- `applicationAuth`: leave it out when users log in with headers that Seed returns. `NONE` only when the business APIs
  accept requests without a login.
- `managementPaths`: only the paths that differ from `/api/seed`, `/api/audit` and `/api/cleanup`.
- `money`: the currency, its decimals, and `MAJOR` or `MINOR` for how the application writes amounts in Seed and deposits.
- `seed`: only when Seed has its own format. Map every field that the standard format needs (guide, section 4).
- `operations`: all three, as found in step 4.
- No comments. JSON has none, and the schema refuses unknown fields.

When a part cannot be described from the code, leave it out rather than invent it. Kronos can import an unfinished
configuration and shows what is missing.

### 6. Validate

Follow [VALIDATION.md](VALIDATION.md). After each write or edit of `kronos-configuration.json`, the plugin has the
configured Kronos portal check it and gives you the result right away: levels 1 to 7, each `pass`, `fail` or
`not-checked`, and Kronos's findings with their place in the file. Correct what Kronos reports and write the file again,
until nothing is left or only parts remain that the code cannot answer, such as a missing `managementAuth`.

- Report only what the plugin's latest result says. A level is passed only when it says `pass`.
- If the result says **NOT VERIFIED**, or no result arrives, Kronos has not checked the file: for example no portal
  address is configured, Kronos is not running, or the file has a line that looks like a secret, which is never sent.
  Then check the file by reading against the schema and the rules of [VALIDATION.md](VALIDATION.md), and write in the
  findings that Kronos did not check it, with the plugin's reason.
- `kronos-validation.json` is written only by the plugin. Never write it, and never report a validation result that the
  plugin did not give.

### 7. Write `kronos-findings.md`

Use this outline:

```markdown
# Kronos findings for <application>

## Summary
Complete for an integration trial: yes / no, because ... ("yes" does not mean that the trial passes: the management key and whether Kronos reaches the application are checked only by the trial)
Plugin version: <the version that the plugin's validation result names>
Validation by Kronos: <the plugin's latest result and the SHA-256 it names, or "not validated" and why>
Management authentication: <BEARER, API_KEY with its header, or NONE, with file:line; or "none found">
Next: <when seed, audit or cleanup is Missing, or Audit or Cleanup Unsupported: the command that builds them, for example
"/kronos:implement seed audit cleanup", and that the team adds --management-auth NONE, API_KEY or BEARER to choose; otherwise "none">

## Application
Language, framework, profile used, port, base path. File references.

## Capabilities
One row each, named exactly: seed, audit, cleanup, management-auth, management-paths, login, reserve, spaces, deposit,
refusals, pending, money.
| Capability | Class: Standard / Compatible / Missing / Unsupported | Evidence (file:line) | Recommendation |

## Mapping
| Configuration field | Value | Source (file:line) | Certainty: found / inferred / assumed |

## Answers of the business APIs
Per API: every answer the code can give, its class, and the source.

## Synchronous or asynchronous
Per API, with the evidence.

## Validation
Per level of VALIDATION.md, as the plugin's latest result says: pass, fail, or not-checked and why.

## Settings the team must supply
Names of settings and where Kronos needs them, for example the management key. Never their values.

## Open questions
```

## Secrets

- Do not open `.env` files, key or certificate files (`*.pem`, `*.key`, `*.p12`, `*.jks`), secret stores, or files named
  like `secrets` or `credentials`. You need only the names of settings, which the code that reads them shows.
- If a configuration file you need contains a secret value, use the setting's name and never repeat the value.
- No key, token, password, real user name or real customer data goes into either output file, also not as an example.
- The management key is entered by a person in Kronos, after the import. Kronos stores it apart and never shows it.
- The plugin enforces part of this: during this workflow it refuses the shell, the web and every tool except reading,
  searching and writing the two output files, and it refuses files that look like they hold secrets. Searches return file
  names only; read a file to see its content. **A refused call is final.** Do not try another way to reach the same file or
  result. Record in the findings what you could not read, and ask the team for the names of settings you need.

## Finish

Tell the team, in a few lines: whether the configuration is complete for an integration trial, what blocks it, that the
management key and whether Kronos reaches the application are checked only by the trial, and the next
steps from the plugin's README, section "After Claude has finished": review the findings, import the file in the Kronos
portal unchanged, enter the management key there, and run the integration trial. When Seed, Audit or Cleanup is missing,
name the `/kronos:implement` command from the findings, which the team may type in this session or a new one.
