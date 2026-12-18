// Kronos guard. One entry for four hook events:
//   prompt    UserPromptSubmit, plugin-wide: a typed /kronos:integrate, /kronos:check or /kronos:implement starts protection
//             for the session. /kronos:implement also records the parts and the management authentication typed with it.
//   session   SessionStart, plugin-wide: a resumed or forked conversation that contains such a command is protected again;
//             one that ran /kronos:implement is restored read-only, so source changes need the command typed again.
//   pre       PreToolUse, plugin-wide, onFailure "block": does nothing in a session without protection, enforces the rules
//             in one with it. When it cannot run at all, Claude Code refuses the call (decision 90, option 3).
//   workflow  PreToolUse, from the skills' frontmatter with onFailure "block": the same rules, and a refusal of every call
//             when the protection the workflow needs is not there.
// The fast path of an unprotected session reads its input, looks for one file and exits. It never writes anything.
// A prompt starts a workflow only when the participant typed the command: at its start, or right after the one block the VS Code
// extension puts before the typed text (state.mjs typedText). Selected or pasted text never starts one.
// It imports only Node.js itself before its own try, so a damaged module of the plugin is caught like any other fault.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2];
const env = process.env;
const pluginRoot = env.CLAUDE_PLUGIN_ROOT || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const claudeDir = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
// Skill hooks get no CLAUDE_PLUGIN_DATA. They find it where Claude Code documents it: plugins/data/<plugin ID with every
// character other than a letter, digit, _ or - replaced by ->. The start of a workflow proves that both are the same.
const documentedDataDir = path.join(claudeDir, 'plugins', 'data', 'kronos-kronos-benchmark');
const dataDir = env.CLAUDE_PLUGIN_DATA || (mode === 'workflow' ? documentedDataDir : undefined);
const ctx = { pluginRoot, dataDir, claudeDir };
const PREFIX = mode === 'workflow' ? 'Kronos guard (workflow check): ' : 'Kronos guard: ';
const NEW_SESSION = 'Start a new Claude Code session in the application\'s folder and type /kronos:integrate (or /kronos:check) again';
const RETYPE = 'Source changes are off: type /kronos:implement with the parts again to approve them';
const SCOPES = {
  check: 'Claude may read only the output folder and the plugin, and may not change any file',
  integrate: 'Claude may read the project, the output folder and the plugin, may write only kronos-configuration.json and kronos-findings.md in the output folder, and has no shell, web or other tools',
  implement: 'Claude may read the project, the output folder and the plugin, may change files of the project only with your approval of each change in Claude Code\'s dialog, never Git, Claude Code or editor settings or files that may hold secrets, may write kronos-configuration.json and kronos-findings.md, and has no shell, web or other tools. Writing kronos-configuration.json ends the source changes',
};

const emit = (o) => {
  process.stdout.write(JSON.stringify(o));
  process.exit(0);
};
const pass = () => process.exit(0);
const deny = (reason) => emit({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: PREFIX + reason } });
const block = (reason) => emit({ decision: 'block', reason: 'Kronos did not start: ' + reason });
const nodeTooOld = () => Number(process.versions.node.split('.')[0]) < 24;
// Windows and macOS find a folder whatever the letter case and Unicode form of its name; so does the guard (see projectKey).
const fold = (p) => (process.platform === 'win32' || process.platform === 'darwin' ? path.resolve(p).normalize('NFC').toLowerCase() : path.resolve(p));

// A command at the start of any line: the typed text may follow the editor's block (state.mjs typedText decides). This only
// selects prompts worth a closer look, and the prompts to refuse when the guard itself fails, which errs on the safe side.
const KRONOS_COMMAND = /(?:^|\n)\s*\/kronos:(integrate|check|implement)(?=\s|$)/;
let state = null; // the module ./state.mjs, loaded inside the try
let input = null;
try {
  input = JSON.parse(readFileSync(0, 'utf8'));
} catch {
  input = null;
}
const projectDir = env.CLAUDE_PROJECT_DIR || input?.cwd;

try {
  if (mode === 'pre' && input && typeof input.tool_name === 'string') {
    const file = stateFile(input.session_id);
    // The fast path of every unprotected session: no state, and nothing left to check from a resume or fork.
    if (!file || (!isFile(file) && !isFile(pendingOf(file)))) pass();
  }
  if (mode === 'prompt' && !KRONOS_COMMAND.test(String(input?.prompt ?? ''))) pass();
  if (mode === 'session') markPending();
  state = await import('./state.mjs');
  if (mode === 'prompt') await onPrompt();
  else if (mode === 'session') onSessionStart();
  else if (mode === 'pre' || mode === 'workflow') await onToolCall();
  pass();
} catch (e) {
  // A fault of the guard itself. In a protected session it refuses; elsewhere it stays out of the way.
  const reason = `the guard failed (${e?.message ?? e}), so the call is refused`;
  if (mode === 'workflow') deny(reason);
  const own = typeof input?.session_id === 'string' ? stateFile(input.session_id) : null;
  if (mode === 'pre' && (own ? isFile(own) || isFile(pendingOf(own)) : protectedHere())) deny(reason);
  if (mode === 'prompt' && KRONOS_COMMAND.test(String(input?.prompt ?? ''))) block(`protection could not be started (${e?.message ?? e})`);
  pass();
}

async function onPrompt() {
  const command = state.typedCommand(input?.prompt);
  if (!command) return;
  const { workflow } = command;
  let implement = null;
  if (workflow === 'implement') {
    const parsed = state.parseImplement(command.args);
    if (parsed.problem) block(`${parsed.problem}. Type it as: ${state.IMPLEMENT_USAGE}`);
    implement = parsed.implement;
  }
  if (nodeTooOld()) block(`Node.js 24 or newer is needed; this is ${process.versions.node}`);
  if (!dataDir) block('the plugin\'s data folder is not available to its hooks');
  if (fold(dataDir) !== fold(documentedDataDir)) {
    block(`the plugin's data folder is not where its workflow check looks for it (${documentedDataDir}). Install kronos from the kronos-benchmark marketplace`);
  }
  if (!projectDir) block('the project folder is not known');
  const projectProblem = checkProject(projectDir);
  if (projectProblem) block(projectProblem);
  const { checkOutputDir } = await import('./rules.mjs');
  const outputDir = env.CLAUDE_PLUGIN_OPTION_OUTPUT_DIR || null;
  const problem = checkOutputDir(outputDir, projectDir, ctx);
  if (problem) block(problem.charAt(0).toUpperCase() + problem.slice(1));
  const file = state.statePath(dataDir, projectDir, input.session_id);
  if (!file) block('this session has no usable ID');
  state.writeState(file, state.newState({
    workflow, sessionId: input.session_id, projectDir, outputDir, portalUrl: env.CLAUDE_PLUGIN_OPTION_PORTAL_URL,
    transcriptPath: input.transcript_path, pluginVersion: pluginVersion(), how: 'typed', implement,
  }));
  try {
    state.cleanup(dataDir);
  } catch {
    /* cleanup is housekeeping, never a reason to stop */
  }
  const scope = SCOPES[workflow];
  const approved = implement
    ? ` Approved parts: ${implement.parts.join(', ')}; management authentication: ${implement.managementAuth ? implement.managementAuth + (implement.managementHeader ? ` (header ${implement.managementHeader})` : '') : 'not typed'}.`
    : '';
  emit({
    systemMessage: `Kronos protection is on for this session: ${scope}.${approved} It stays on until the session ends, also after /compact and resume. Use a new session for other work. These are guardrails on Claude Code's tools, not a sandbox.`,
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: `Kronos protection is on (${workflow}): ${scope}.${approved} Search results are file names and counts only. A refused call is final: do not try another way.` },
  });
}

function onSessionStart() {
  const file = state.statePath(dataDir, projectDir, input?.session_id);
  if (!file) return;
  const existing = state.readState(file, input.session_id, projectDir);
  if (existing.state) {
    dropPending(file);
    if (existing.state.workflow === 'implement' && input.source !== 'compact') {
      // A resumed session keeps its ID and its state file: its approval of source changes does not come back by itself.
      state.writeState(file, readOnly(existing.state, `restored read-only at session start (${input.source ?? 'unknown'})`));
      emit({ systemMessage: `Kronos protection is still on for this session, read-only (integrate). ${RETYPE}. Use a new session for other work.` });
    }
    emit({ systemMessage: `Kronos protection is still on for this session (${existing.state.workflow}). Use a new session for other work.` });
  }
  if (existing.problem) {
    emit({ systemMessage: `The Kronos protection state of this session ${existing.problem}; every tool call will be refused. ${NEW_SESSION}.` });
  }
  const found = state.workflowInTranscript(input.transcript_path);
  // A resumed or forked conversation may get its copied history only after this hook. The note of markPending() lets its
  // first tool call check again.
  if (!found) return;
  const workflow = restoredWorkflow(found);
  try {
    state.writeState(file, state.newState({
      workflow, sessionId: input.session_id, projectDir, outputDir: env.CLAUDE_PLUGIN_OPTION_OUTPUT_DIR || null,
      portalUrl: env.CLAUDE_PLUGIN_OPTION_PORTAL_URL, transcriptPath: input.transcript_path, pluginVersion: pluginVersion(), how: `session start (${input.source ?? 'unknown'})`,
      note: found === 'implement' ? 'ran /kronos:implement; restored read-only' : null,
    }));
    dropPending(file);
  } catch (e) {
    emit({
      systemMessage: `This conversation ran /kronos:${workflow}, but its protection could not be restored (${e.message}). Do not continue it. ${NEW_SESSION}.`,
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'Kronos protection could not be restored in this session. Do not continue the Kronos workflow and do not use any tool; tell the team to start a new session.' },
    });
  }
  const retype = found === 'implement' ? ` It is read-only now (integrate). ${RETYPE}.` : '';
  emit({ systemMessage: `This conversation ran /kronos:${found}, so Kronos protection is on again.${retype} Use a new session for other work.` });
}

/** A restored session never gets back the approval of source changes: /kronos:implement becomes the read-only integrate. */
function restoredWorkflow(workflow) {
  return workflow === 'implement' ? 'integrate' : workflow;
}

function readOnly(current, note) {
  return state.newState({
    workflow: 'integrate', sessionId: current.sessionId, projectDir, outputDir: current.outputDir, portalUrl: current.portalUrl,
    transcriptPath: current.transcriptPath, pluginVersion: current.pluginVersion, how: current.startedBy, note,
  });
}

async function onToolCall() {
  if (!input || typeof input.tool_name !== 'string') {
    if (mode === 'workflow' || protectedHere()) deny('the tool call could not be read, so it is refused');
    return;
  }
  const file = state.statePath(dataDir, projectDir, input.session_id);
  if (mode === 'pre' && file && !isFile(file) && isFile(pendingOf(file))) armFromPending(file);
  if (mode === 'pre' && (!file || !isFile(file))) return;
  if (!dataDir) deny(`the plugin's data folder is not available, so the protection cannot be checked. ${NEW_SESSION}`);
  if (!file) deny(`this session has no usable ID, so its protection cannot be checked. ${NEW_SESSION}`);
  const { state: current, problem } = state.readState(file, input.session_id, projectDir);
  if (problem) deny(`the protection state of this session ${problem}. ${NEW_SESSION}`);
  if (!current) deny(`the Kronos protection is not active in this session, so no tool may be used. ${NEW_SESSION}`);
  if (nodeTooOld()) deny(`Node.js 24 or newer is needed; this is ${process.versions.node}`);
  const { decide } = await import('./rules.mjs');
  const result = decide(input, current, ctx);
  if (result?.deny) deny(result.deny);
  if (result?.ask) emit({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: result.ask } });
  if (current.workflow === 'implement' && writesConfiguration(current)) {
    // The final configuration is written read-only: from here on the session is integrate, until implement is typed again.
    state.writeState(file, readOnly(current, 'source changes ended when kronos-configuration.json was written'));
    emit({ systemMessage: `Kronos: source changes are finished for this session; the configuration is now written and validated read-only. To change the application again, type /kronos:implement again.` });
  }
  if (result?.update) {
    emit({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow', permissionDecisionReason: result.reason, updatedInput: result.update } });
  }
}

/** The first tool call after a resume or fork whose transcript was not readable at its start: protect it if it ran Kronos. */
function armFromPending(file) {
  const pending = pendingOf(file);
  let note = {};
  try {
    note = JSON.parse(readFileSync(pending, 'utf8'));
  } catch {
    /* damaged: use this call's transcript */
  }
  const transcript = input.transcript_path || note.transcriptPath;
  const workflow = state.workflowInTranscript(transcript);
  if (workflow) {
    state.writeState(file, state.newState({
      workflow: restoredWorkflow(workflow), sessionId: input.session_id, projectDir, outputDir: env.CLAUDE_PLUGIN_OPTION_OUTPUT_DIR || null,
      portalUrl: env.CLAUDE_PLUGIN_OPTION_PORTAL_URL, transcriptPath: transcript, pluginVersion: pluginVersion(), how: `first tool call after ${note.source ?? 'a resume'}`,
      note: workflow === 'implement' ? 'ran /kronos:implement; restored read-only' : null,
    }));
  }
  if (workflow || isFile(transcript ?? '')) unlinkSync(pending); // decided; a missing transcript is checked again next time
}

/**
 * A resumed or forked session in a project where Kronos ran: leave a note before anything that can fail, so that the first
 * tool call checks the conversation even when the rest of this hook crashes or times out. Node.js alone; no new folders.
 */
function markPending() {
  if (!input || input.source === 'startup' || input.source === 'clear') return;
  const file = stateFile(input.session_id);
  if (!file || isFile(file)) return;
  try {
    if (!statSync(path.dirname(file)).isDirectory()) return;
  } catch {
    return; // Kronos never ran in this project, or its states were cleaned up: there is nothing to restore
  }
  writeFileSync(pendingOf(file), JSON.stringify({ transcriptPath: input.transcript_path ?? null, source: input.source ?? null }) + '\n');
}

function dropPending(file) {
  try {
    unlinkSync(pendingOf(file));
  } catch {
    /* there was none */
  }
}

/** For a call whose session cannot be identified: is any session of this project protected? Then refuse. */
function protectedHere() {
  try {
    const file = stateFile('00000000-0000-0000-0000-000000000000');
    return !!file && readdirSync(path.dirname(file)).some((n) => n.endsWith('.json'));
  } catch {
    return false;
  }
}

/** The same path as statePath() in state.mjs, with Node.js alone; the tests prove that both agree. */
function stateFile(sessionId) {
  if (!dataDir || !projectDir || typeof sessionId !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(sessionId)) return null;
  const key = createHash('sha256').update(fold(projectDir)).digest('hex').slice(0, 32);
  return path.join(dataDir, 'sessions', key, sessionId + '.json');
}

function pendingOf(file) {
  return file.replace(/\.json$/, '.pending');
}

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** The project must be an application folder, not a home folder or a folder above Claude Code's own data. */
function checkProject(dir) {
  const p = fold(dir);
  const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  if (p === fold(path.parse(p).root)) return 'Claude Code runs in the root of a drive. Start it in the application\'s folder';
  for (const special of [os.homedir(), ctx.claudeDir, dataDir]) {
    if (special && inside(fold(special), p)) return 'Claude Code runs in a folder that contains your home folder or Claude Code\'s own data. Start it in the application\'s folder';
  }
  return null;
}

/** Whether this call writes or edits kronos-configuration.json in the output folder (it was allowed by the rules already). */
function writesConfiguration(current) {
  const p = input.tool_input?.file_path;
  if ((input.tool_name !== 'Write' && input.tool_name !== 'Edit') || typeof p !== 'string' || !current.outputDir) return false;
  return fold(path.resolve(projectDir, p)) === fold(path.join(current.outputDir, 'kronos-configuration.json'));
}

function pluginVersion() {
  try {
    return JSON.parse(readFileSync(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), 'utf8')).version ?? null;
  } catch {
    return null;
  }
}
