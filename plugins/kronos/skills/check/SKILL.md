---
description: Check the Kronos configuration in the configured output folder again, for example after a Kronos update. Changes nothing. Start it yourself with /kronos:check.
disable-model-invocation: true
allowed-tools: Read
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

# Kronos check

Read `kronos-configuration.json` in `${user_config.output_dir}`. If this folder is empty or still reads as a placeholder,
stop and tell the team to set it with `/plugin configure kronos@kronos-benchmark`.

When the file has been read, the plugin has the configured Kronos portal check it and gives you the result right away.
It also writes it to `kronos-validation.json`. Report it to the team as it is, level by level as in
[VALIDATION.md](../integrate/VALIDATION.md), and say what each finding means for the import and the integration trial.
If the result warns that the plugin and Kronos use different schemas, say that the plugin should be updated.

- If the result says **NOT VERIFIED**, or no result arrives, say that Kronos has not checked the file, with the plugin's
  reason and what it says the team can do. Recommend the import in the portal only when the plugin does: never for a file
  with a fault that the result names. Do not check it yourself and do not report a result of your own.
- Do not change the file. If it needs changes, tell the team to run `/kronos:integrate` again, which describes the
  application from its source code.
- Never write `kronos-validation.json`. Only the plugin writes it.
- During this command the plugin lets you read only the output folder and the plugin's own files, and refuses every change
  and every other tool. A refused call is final: report it, do not try another way.
