// Kronos validation hook: PostToolUse, plugin-wide, for Read, Write and Edit. In a session that a Kronos command protects,
// a read or change of kronos-configuration.json in the output folder lets Kronos check that file (validation.mjs), and
// Claude receives the result. Every other call exits at once: the file name is checked before anything else.
// A failure of this hook never lets a result appear: the earlier result is removed before Kronos is asked.
import { readFileSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;
let input = null;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
const file = input?.tool_input?.file_path;
if (typeof file !== 'string' || path.basename(file).toLowerCase() !== 'kronos-configuration.json') process.exit(0);

const say = (text) => {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }));
  process.exit(0);
};

let evidence = null;
try {
  const pluginRoot = env.CLAUDE_PLUGIN_ROOT || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const dataDir = env.CLAUDE_PLUGIN_DATA;
  const projectDir = env.CLAUDE_PROJECT_DIR || input.cwd;
  const claudeDir = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const state = await import('./state.mjs');
  const stateFile = state.statePath(dataDir, projectDir, input.session_id);
  if (!stateFile) process.exit(0);
  const { state: current } = state.readState(stateFile, input.session_id, projectDir);
  if (!current?.outputDir) process.exit(0); // no Kronos command in this session: nothing is sent anywhere
  const outputDir = path.resolve(projectDir, current.outputDir);
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!same(path.resolve(projectDir, file), path.join(outputDir, 'kronos-configuration.json'))) process.exit(0);
  evidence = path.join(outputDir, 'kronos-validation.json');
  const { validate } = await import('./validation.mjs');
  const { message } = await validate({
    outputDir, projectDir, portalUrl: current.portalUrl, configuredUrl: env.CLAUDE_PLUGIN_OPTION_PORTAL_URL || null,
    pluginRoot, workflow: current.workflow, ctx: { pluginRoot, dataDir, claudeDir },
  });
  say(message);
} catch (e) {
  if (evidence) {
    try {
      unlinkSync(evidence); // an earlier result must not stand for a file that was not checked
    } catch {
      /* there was none */
    }
  }
  say(`Kronos validation failed (${e?.message ?? e}). The file is NOT validated, and there is no validation result. Say so; do not check it yourself.`);
}
