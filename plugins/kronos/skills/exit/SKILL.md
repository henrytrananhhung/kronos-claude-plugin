---
description: End Kronos protection in this session and return to normal work; reports what the Kronos workflow left unfinished. Start it yourself with /kronos:exit.
disable-model-invocation: true
---

# Kronos exit

The team typed `/kronos:exit`. The plugin has turned Kronos protection off for this session only and showed the team what is
unfinished. The rules of the Kronos workflow no longer apply in this session; the team's own instructions and Claude Code's
own permissions do. Other sessions and the plugin's installation are not affected.

Reply in two or three sentences, without using a tool: say that Kronos protection is off in this session, and repeat the
unfinished work the plugin reported, if any, with what it means: refused or unchanged files leave their part unfinished, and
a configuration that was not written again after the changes needs `/kronos:integrate`. Typing `/kronos:integrate`,
`/kronos:check` or `/kronos:implement` turns protection on again.
