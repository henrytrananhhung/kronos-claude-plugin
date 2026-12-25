# Kronos plugin for Claude Code

Kronos benchmarks parking applications over HTTP with JSON. To test yours, it needs one configuration file that says how to
reach your application and what its answers mean. This plugin lets Claude Code read your application's source code and
write that file for you, with a report of what it found and what is missing. The Kronos portal imports the file as it is.
If your application lacks Seed, Audit or Cleanup, the plugin can also build them in your code, when you ask for it and after
you approve its plan.

Nothing from Kronos is installed in your application. Claude reads your code and writes two files into one folder that
you choose.

## Before you start

| You need | Why |
|---|---|
| Claude Code 2.1.352 or newer | The plugin uses its plugin settings, skills and hook decisions |
| Node.js 24 or newer (an LTS version), as `node` for the program that starts Claude Code | The plugin's protection runs with it. No packages are installed. See below for each system |
| Git, with read access to the plugin's repository over HTTPS | Claude Code downloads and updates the plugin with your Git. If the repository asks for a login, store it with a credential helper, for example `gh auth login`, then `gh auth setup-git`. A `GITHUB_TOKEN` alone is not enough for updates in the background |
| The address at which Kronos will reach your application | A shared Kronos on Google Cloud accepts only a public `https://` address on port 443, which an administrator approves before the first trial: [Local and shared Kronos](skills/integrate/docs/integration-guide.md#local-and-shared-kronos). With a local Kronos, use `https://` when your application offers it. Kronos uses the address exactly as written and follows no redirect, and with `https://` it accepts only a certificate from a public certificate authority that names the host, no self-signed or development certificate. On the same computer as Kronos it is `http://host.docker.internal:<port>`, not `localhost`. With Docker Engine on Linux, the application must also listen on an address that containers reach (`0.0.0.0` or the bridge address), not only on `127.0.0.1`; the Kronos README explains it |
| Somebody with access to the Kronos portal | For the import and the integration trial. That can be you |

**Node.js and Git on your system.** Check with `node --version` and `git --version` in the terminal where you start
Claude Code. If you start Claude Code from the Dock, the Start menu or an editor, that program must find the same `node`.

| System | Node.js 24 or newer | Git and your login |
|---|---|---|
| Windows | The installer from nodejs.org | Git for Windows, which Claude Code needs anyway. Its credential manager asks for your GitHub login once |
| macOS | The installer from nodejs.org, or Homebrew's `node`. Homebrew's `node@24` is not on the `PATH` until you add it. With nvm, the `node` of your terminal may be missing in programs started from the Dock: start Claude Code from the terminal | `xcode-select --install` (Apple's Git) or Homebrew's `git`, then `gh auth login` and `gh auth setup-git` |
| Linux | nodejs.org, NodeSource or nvm. The `nodejs` packages of Debian 12 and Ubuntu 22.04 and 24.04 are too old | Your distribution's `git`, then `gh auth login` and `gh auth setup-git`. Without a credential helper, installing and updating fail |

With Node.js 18 to 23 a Kronos command does not start and says why; other work is not affected. With an older Node.js,
or none, the protection cannot run at all: see "When something fails".

## Install

Install the plugin **for your application's repository only** (Claude Code's `local` scope). Its protection checks every
tool call in each project where it is enabled, and if it cannot run, it refuses those calls (see "When something fails").
Installed for one repository, it never affects your other projects. In a terminal, in your application's repository, with
the repository address that your Kronos contact gives you:

```text
claude plugin marketplace add https://github.com/<owner>/kronos-claude-plugin.git
claude plugin install kronos@kronos-benchmark --scope local
```

In Claude Code's `/plugin` dialog, choose the same scope: for you, in this repository only. The `project` scope also
works, but it writes the plugin into the repository's `.claude/settings.json`, so it is enabled for everybody who
clones the repository. Avoid the `user` scope, which enables the plugin in every project.

While installing, Claude Code lists what the plugin's hooks may do: read every prompt you send, and approve or rewrite
tool calls. That is the protection described under "Protection while a Kronos command runs". It reads a prompt only to
recognise a Kronos command. In a protected session it refuses tool calls, and it approves only one kind by itself: a
search, after changing it to return file names and counts instead of lines.

The first command only records where the plugin comes from, in your user settings; it enables nothing. The `local`
scope of the second writes `.claude/settings.local.json` into your repository. Keep that file out of Git, for example
with a line `.claude/settings.local.json` in `.gitignore` or `.git/info/exclude`. Uninstalling leaves the file behind
with an empty list; delete it if your repository had none before.

**Set two settings before the first run.** Installing in a terminal does not ask for them. In Claude Code, type
`/plugin configure kronos@kronos-benchmark`; in a terminal, `claude plugin configure kronos@kronos-benchmark` shows which
are not set yet.

| Setting | Required | Meaning |
|---|---|---|
| **Output folder** (`output_dir`) | Required | The only folder where Claude writes `kronos-configuration.json` and `kronos-findings.md`. Create an empty folder of its own first, outside your source code, for example in your home folder. It may hold only these Kronos files; the files that Finder (`.DS_Store`), Windows Explorer (`Thumbs.db`, `desktop.ini`) and KDE (`.directory`) add when you open it are ignored. Give its real path: on macOS not one in `/tmp` or `/var`, which are links. If Kronos says that the folder resolves to another place, set the path it names |
| **Kronos portal address** (`portal_url`) | Optional | The Kronos portal that checks the configuration: `https://`, or `http://` only for this computer, for example `http://localhost:8090`. Setting it approves sending the configuration there, and only there; redirects are never followed. Give the portal's address without a path: the plugin uses only its scheme, host and port. Leave it empty to send nothing; the configuration is then validated only when you import it. **The plugin cannot sign in**, so leave it empty for a shared Kronos behind a Google sign-in |

## Run it

Open Claude Code in your application's repository, not in your home folder, and type, with your own values:

```text
/kronos:integrate <base URL> <configuration profile, or "default">
```

This works in a terminal and in the Claude Code panel of VS Code, also with a file open or lines selected. Type the command
at the start of your message: a command after other text, or inside selected or pasted text, starts nothing.

Claude reads the plugin's reference files and your code, classifies what your application offers and writes the two files.
Each time it writes the configuration, the plugin has your Kronos portal check it, and Claude corrects what Kronos reports.
It does not change your code. Only you can start the command; Claude never starts it on
its own.

To check an existing configuration again, for example after a Kronos update, type `/kronos:check`. It changes nothing.

### Building what is missing

When the findings say that Seed, Audit or Cleanup is **Missing**, type, in the same session or a new one:

```text
/kronos:implement seed audit cleanup --management-auth NONE|API_KEY|BEARER [--management-header <name>]
```

Name only the parts you want built. `--management-auth` is your choice of how Kronos proves itself at the three endpoints
(Integration Guide, section 3): `BEARER` (`Authorization: Bearer <key>`), `API_KEY` (the key alone in a header you name
with `--management-header`) or `NONE` (no key: allowed, but then only your network protects them, so use it only in an
isolated environment). If you leave it out, Claude keeps a compatible authentication your code already has, or asks you to
choose; it never chooses one for you and never creates a key. Write further wishes on the next lines, for example the
environment variable that should hold the key. Anything else on the command's own line stops the command.

Claude reads the earlier findings, checks them against your code and explains its plan. Then it writes the plan, with the
files it will change, to `kronos-plan.json` in the output folder, and **Claude Code asks you to approve it**, in every
permission mode. Nothing in your repository changes before that. After the approval, Claude Code's permission mode decides,
the same in the terminal (Shift+Tab) and in VS Code (the mode under the prompt box); switch whenever you like:

| Mode | Changes of files in the plan |
|---|---|
| Manual (Ask before edits), dontAsk, bypass permissions | each one asked in Claude Code's dialog |
| Auto, Edit automatically (accept edits) | decided by Claude Code itself, as for any other edit |
| Plan mode | none: Claude Code allows no edits |

In every mode, Claude Code asks you first for a file outside the plan (the scope grows) and for every change of
dependencies and builds, database migrations and schemas, Docker or CI files. A change you refuse is not tried again in
the same turn, also not after you switch modes; later, Claude Code asks you again before any retry, and Claude reports
what your refusal leaves unfinished. Claude never changes Git, Claude Code or editor settings (`.git`, `.claude`,
`.vscode`, `.idea`, `.devcontainer`, `.mcp.json`, `CLAUDE.md`) or files that may hold secrets, never commits, and has no
shell: you build and test the application yourself. When the changes are done, Claude writes the configuration again: from
that moment on the session is read-only for your code, and Kronos validates the file as usual. To change code again, type
`/kronos:implement` again; it needs a new plan. `kronos-plan.json` stays in the output folder and stops nothing; the portal
imports only `kronos-configuration.json`.

### The validation by Kronos

The plugin asks the configured Kronos portal for its own check: the same as **My App** does, and nothing is stored in
Kronos or sent to your application. It writes the result to `kronos-validation.json` in the output folder. That file is
written only by the plugin, never by Claude:

- `result`: `accepted`, `saveable-with-findings`, `not-saveable`, `not-importable`, `has-findings` or `not-verified`;
- the seven levels of [VALIDATION.md](skills/integrate/VALIDATION.md), each with its reason, and Kronos's findings with their
  place in the file;
- which bytes were checked (SHA-256), by which portal, and whether the plugin and Kronos use the same schemas.

**`not-verified` means that Kronos did not check the file.** The summary says why:

- **The portal is the reason:** no portal address is set, the portal is not running, it asks for a sign-in, or it answered with a
  redirect or an error. When it turns the plugin away, for example with a sign-in, the configuration is not sent at all.
  `nextStep` then says what you can do: **import the file in the portal, which runs the same check** and stores nothing until
  you save. For a file that the portal could not import unchanged, it asks for a correction first.
- **The file is the reason:** it has a line that looks like a secret, is larger than 900 KiB or is not UTF-8 text. Such a file is
  never sent. **Do not import it either: correct it first.**

Levels 6 (integration trial) and 7 (official benchmark) are always decided by Kronos itself, later.

## After Claude has finished

1. **Read `kronos-findings.md`.** Check every line marked "inferred" or "assumed". Every capability marked **Missing** or
   **Unsupported** has to be built or changed by your team before a trial can work, usually Seed, Audit or Cleanup: by
   hand, as the [integration guide](skills/integrate/docs/integration-guide.md) describes, or with `/kronos:implement`
   (see "Building what is missing"). Then build and start the application, and set the management key in the setting
   that the findings name.
2. **Look at `kronos-validation.json`**: `accepted`, or `saveable-with-findings` with findings you expected, such as a
   missing `managementAuth` before Seed, Audit and Cleanup exist. While level 3 fails or a line looks like a secret, have the
   file corrected first and do not import it.
3. **Import** the configuration unchanged in the Kronos portal: **My App**, then **Import a configuration**, and choose
   `kronos-configuration.json`. Kronos checks it and shows every problem at the step where it belongs. Nothing is saved until
   you save it. Do not edit the file by hand: if something is wrong, run `/kronos:integrate` again. On a shared Kronos, an
   application ID belongs to the person who saved it first; when that is somebody else, choose another ID.
4. **Enter the management key** in step **Connection**, if your configuration uses one. It never belongs in the file.
5. **Review** the request previews, then **save**.
6. **Run the integration trial** from the same page. It shows whether the setup fits, step by step, and is no proof of
   performance. Fix what it reports, in the application or by running the plugin again, and repeat. On a shared Kronos, an
   administrator approves the address of your application first.

When the trial passes, the application is ready for the benchmarks in
[docs/workloads.md](skills/integrate/docs/workloads.md). Official ones on a shared Kronos also need
[infrastructure monitoring](skills/integrate/docs/integration-guide.md#local-and-shared-kronos).

## Protection while a Kronos command runs

Typing `/kronos:integrate`, `/kronos:check` or `/kronos:implement` turns on the plugin's protection for that Claude Code
session, and Claude Code shows a short note that it is on. Before that, and in every session without a Kronos command, the
plugin does nothing. **`/kronos:exit`** turns it off again in that session only, at any point, and lists what is unfinished;
the next Kronos command turns it on again.

| While it is on | `/kronos:integrate` | `/kronos:check` | `/kronos:implement` |
|---|---|---|---|
| Claude may read | your repository, the output folder and the plugin | the output folder and the plugin | as `/kronos:integrate` |
| Claude may write | only `kronos-configuration.json` and `kronos-findings.md` in the output folder | nothing | files of your repository **after you approve the plan**, as described in [Building what is missing](#building-what-is-missing), until the configuration is written; the two output files and `kronos-plan.json` |
| The plugin sends | the configuration, to the configured portal only, after each write or edit | the configuration, after Claude reads it | as `/kronos:integrate` |
| Searches return | file names and counts, never lines of content | the same, in its folders | as `/kronos:integrate` |
| Shell, web, subagents, MCP servers and every other tool | refused | refused | refused |

Always refused, in all three:

- files whose names usually hold secrets: `.env*`, `*.pem`, `*.key`, keystores, names with `secret` or `credential`, `.git`,
  `.netrc`, `.npmrc` and similar;
- files whose content looks like a secret. Claude learns the line numbers, never the values, and asks you for the names
  of the settings instead;
- Claude Code's own folders and the usual credential folders in your home folder, such as `~/.ssh` and `~/.aws`;
- an output file that is a link or a hard link, or a path through a link, a stream or a network share;
- text with something that looks like a secret, in either output file.

**How long:** until the session ends, also after `/compact`, after Claude Code was closed and the session resumed
(`--resume`, `/resume`), and in a fork of it. A resumed or forked `/kronos:implement` session comes back **read-only**, as
`/kronos:integrate`: your approval of source changes and of the plan never returns by itself, so type `/kronos:implement`
again if you want more changes. A session that ended protection with `/kronos:exit` stays without it when resumed or
forked. `/clear` starts a new, empty session without protection. **Type `/kronos:exit` before other work in the same
session.**

**What it is not:** these are guardrails on Claude Code's tool calls, enforced by the plugin's hooks. They are not a
sandbox and do not isolate your computer. Secrets in file content are found by patterns, so an unusual secret can pass.
Commands that you run yourself with `!` are not checked.

**When something fails:**

| Situation | What happens |
|---|---|
| The output folder is missing, not empty of other files, or the repository itself; or Claude Code runs in your home folder | The command does not start, with the reason |
| Node.js is missing or older than 18, the plugin's script fails or does not answer within 30 seconds | **Every tool call is refused in every Claude Code session of a repository where the plugin is enabled**, also in sessions without a Kronos command, and also in resumed and forked Kronos sessions. Claude Code says that the kronos hook failed. Install Node.js 24 or update the plugin. To work without it meanwhile, disable it for this repository: `claude plugin disable kronos@kronos-benchmark --scope local` |
| The same in a repository where the plugin is not enabled | Nothing changes: its hooks do not run there |
| Hooks are turned off (`disableAllHooks`, or an organisation policy that allows only managed hooks), or the plugin is disabled | There is no protection at all. Do not run a Kronos command then |

**State:** one small file per protected session, in Claude Code's data folder of the plugin
(`~/.claude/plugins/data/kronos-kronos-benchmark/sessions`). It holds the workflow, the session and the two settings,
never content of your files. Files of sessions that can no longer be resumed are removed after 7 days, at the start of
the next Kronos command. Uninstalling the plugin removes the folder.

Optional, as an extra safeguard that also works without the plugin: keep Claude Code away from secrets with these rules
in `.claude/settings.local.json` of your repository.

```json
{
  "permissions": {
    "deny": ["Read(**/.env)", "Read(**/.env.*)", "Read(**/*.pem)", "Read(**/*.key)", "Read(**/*.p12)", "Read(**/*.jks)"]
  }
}
```

## Updates

Use the newest plugin: the configuration must match the Kronos that you test with. Claude Code does not update plugins
of this marketplace automatically unless you turn that on under `/plugin`, **Marketplaces**. Otherwise update with
`claude plugin update kronos@kronos-benchmark` and restart Claude Code. [release.json](release.json) says which version of
the Kronos configuration this plugin writes.

## Contents

| File | For |
|---|---|
| [skills/integrate/SKILL.md](skills/integrate/SKILL.md) | `/kronos:integrate`: the instructions for Claude |
| [skills/integrate/CAPABILITIES.md](skills/integrate/CAPABILITIES.md) | The four classes of capabilities, and what Kronos needs that an application may not have yet |
| [skills/integrate/VALIDATION.md](skills/integrate/VALIDATION.md) | How the configuration is checked, before and in Kronos |
| [skills/integrate/RULES.md](skills/integrate/RULES.md) | The rules of Kronos that the schema cannot express |
| [skills/integrate/docs/integration-guide.md](skills/integrate/docs/integration-guide.md) | What your application needs: the complete participant guide |
| [skills/integrate/docs/workloads.md](skills/integrate/docs/workloads.md) | The official benchmarks and their requirements |
| [skills/integrate/contract/](skills/integrate/contract/README.md) | JSON Schemas, the management API and examples |
| [skills/check/SKILL.md](skills/check/SKILL.md) | `/kronos:check` |
| [skills/implement/SKILL.md](skills/implement/SKILL.md) | `/kronos:implement` |
| [skills/exit/SKILL.md](skills/exit/SKILL.md) | `/kronos:exit` |
| [hooks/](hooks/hooks.json) | The protection while a Kronos command runs, and the validation by Kronos |
| [release.json](release.json) | Plugin version, Kronos configuration version and the sources it was built from |
