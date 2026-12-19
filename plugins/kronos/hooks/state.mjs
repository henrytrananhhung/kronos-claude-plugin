// Session state of the Kronos guard: where it lives, how it is written, read, re-armed and cleaned up.
// One file per session and project: <plugin data>/sessions/<project key>/<session ID>.json. Only these hooks write it.
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeSync } from 'node:fs';
import path from 'node:path';

export const STATE_VERSION = 1;
export const WORKFLOWS = ['integrate', 'check', 'implement'];
/** The state a typed /kronos:exit leaves: no protection in this session, and the skills' own hooks let every call pass. */
export const EXITED = 'exited';
export const PARTS = ['seed', 'audit', 'cleanup'];
export const MANAGEMENT_AUTH = ['NONE', 'API_KEY', 'BEARER'];
const SESSION_ID = /^[A-Za-z0-9-]{1,128}$/;
const DAY = 24 * 60 * 60 * 1000;

/** The workflow a typed prompt starts ('exit' for /kronos:exit), or null. Only the plugin's own, namespaced commands count. */
export function typedWorkflow(prompt) {
  return typedCommand(prompt)?.workflow ?? null;
}

/** The typed command: its workflow and the rest of its line (the arguments), or null. Later lines are free text. */
export function typedCommand(prompt) {
  const m = /^\s*\/kronos:(integrate|check|implement|exit)(?=\s|$)([^\r\n]*)/.exec(typedText(prompt) ?? '');
  return m ? { workflow: m[1], args: m[2].trim() } : null;
}

export const IMPLEMENT_USAGE = '/kronos:implement seed audit cleanup [--management-auth NONE|API_KEY|BEARER] [--management-header <header name>]';
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,64}$/;

/**
 * The approval that /kronos:implement was typed with: the parts to build and an optional management authentication.
 * Anything else on the line refuses the command, so that only words the participant chose can widen the session.
 */
export function parseImplement(args) {
  const tokens = String(args ?? '').split(/[\s,]+/).filter(Boolean);
  const parts = [];
  let managementAuth = null;
  let managementHeader = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const flag = /^(--management-auth|--management-header)(?:=(.*))?$/.exec(t);
    if (flag) {
      const value = flag[2] ?? tokens[++i];
      if (!value) return { problem: `${flag[1]} needs a value` };
      if (flag[1] === '--management-auth') {
        if (managementAuth) return { problem: '--management-auth is given twice' };
        managementAuth = value.toUpperCase().replace('-', '_');
        if (!MANAGEMENT_AUTH.includes(managementAuth)) return { problem: `--management-auth must be NONE, API_KEY or BEARER, not "${value}"` };
      } else {
        if (managementHeader) return { problem: '--management-header is given twice' };
        if (!HEADER_NAME.test(value)) return { problem: `"${value}" is not a header name` };
        managementHeader = value;
      }
      continue;
    }
    const part = t.toLowerCase();
    if (!PARTS.includes(part)) return { problem: `"${t}" is not a part that /kronos:implement builds (seed, audit, cleanup)` };
    if (!parts.includes(part)) parts.push(part);
  }
  if (!parts.length) return { problem: 'name the parts to build: seed, audit, cleanup or several of them' };
  if (managementHeader && managementAuth !== 'API_KEY') return { problem: '--management-header belongs to --management-auth API_KEY' };
  return { implement: { parts, managementAuth, managementHeader } };
}

// Claude Code joins the text blocks of a prompt with a line break before UserPromptSubmit sees it. The VS Code extension puts
// one block before the typed text: the open file, or the selected lines (wording of extension 2.1.352). Only those two are
// removed. Anything else, such as pasted code, terminal output or a mention, stays, so the command must then start the prompt.
const OPENED_FILE = /^<ide_opened_file>The user opened the file [^\n]* in the IDE\. This may or may not be related to the current task\.<\/ide_opened_file>\n/;
const SELECTION_START = /^<ide_selection>The user selected the lines \d+ to \d+ from [^\n]*:\n/;
const SELECTION_END = 'This may or may not be related to the current task.</ide_selection>\n';

/**
 * The text the participant typed, without the editor's block before it; null when it cannot be told apart. The selected
 * lines are the team's own text and may hold anything, so a selection counts only when its end appears exactly once.
 */
export function typedText(prompt) {
  if (typeof prompt !== 'string') return null;
  const opened = OPENED_FILE.exec(prompt);
  if (opened) return prompt.slice(opened[0].length);
  if (!SELECTION_START.test(prompt)) return prompt;
  const end = prompt.indexOf(SELECTION_END);
  if (end < 0 || prompt.indexOf(SELECTION_END, end + 1) >= 0) return null;
  return prompt.slice(end + SELECTION_END.length);
}

/**
 * The key of a project's sessions. Windows and macOS find a folder whatever the letter case and Unicode form of its name
 * (Claude Code keeps the spelling that was typed), so every spelling of one folder gets the same key there. On a
 * case-sensitive macOS volume two folders may then share a key: that adds protection, never removes it.
 */
export function projectKey(projectDir, platform = process.platform) {
  const p = path.resolve(projectDir);
  const id = platform === 'win32' || platform === 'darwin' ? p.normalize('NFC').toLowerCase() : p;
  return createHash('sha256').update(id).digest('hex').slice(0, 32);
}

/** The state file of a session in a project, or null when the session ID cannot be a file name. */
export function statePath(dataDir, projectDir, sessionId) {
  if (!dataDir || !projectDir || typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return null;
  return path.join(dataDir, 'sessions', projectKey(projectDir), sessionId + '.json');
}

/** Writes the state atomically: a temporary file in the same folder, then a rename. Reads it back to prove it. */
export function writeState(file, state) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const fd = openSync(tmp, 'wx');
  try {
    writeSync(fd, JSON.stringify(state, null, 2) + '\n');
  } finally {
    closeSync(fd);
  }
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(tmp, file);
      break;
    } catch (e) {
      // Windows refuses a rename while another process reads the target; the guard only holds it for a moment.
      if (attempt >= 20 || (e.code !== 'EPERM' && e.code !== 'EACCES' && e.code !== 'EBUSY')) {
        try { unlinkSync(tmp); } catch { /* already gone */ }
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  const back = readState(file, state.sessionId, state.projectDir);
  if (back.problem) throw new Error('the state could not be read back: ' + back.problem);
  return back.state;
}

/** Reads and checks a state file. A file that exists but cannot be trusted gives a problem, never null. */
export function readState(file, sessionId, projectDir) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { state: null };
    return { problem: `cannot be read (${e.code ?? 'error'})` };
  }
  let s;
  try {
    s = JSON.parse(text);
  } catch {
    return { problem: 'is damaged' };
  }
  if (!s || typeof s !== 'object' || s.version !== STATE_VERSION) return { problem: 'has an unknown version' };
  if (!WORKFLOWS.includes(s.workflow) && s.workflow !== EXITED) return { problem: 'names no Kronos workflow' };
  if (s.sessionId !== sessionId) return { problem: 'belongs to another session' };
  if (projectKey(s.projectDir ?? '') !== projectKey(projectDir)) return { problem: 'belongs to another project' };
  if (s.outputDir !== null && typeof s.outputDir !== 'string') return { problem: 'has an unreadable output folder' };
  if (s.workflow === 'implement' && !(Array.isArray(s.implement?.parts) && s.implement.parts.length)) return { problem: 'names no approved parts' };
  if (s.workflow === 'implement' && !validCycle(s.implement)) return { problem: 'has an unreadable implementation cycle' };
  return { state: s };
}

/**
 * One implementation cycle, from a typed /kronos:implement to the configuration written again: its own ID, the plan the
 * team approved in it (null until then), the files added to it with approval, the files changed, the changes asked in
 * Claude Code's dialog and not finished yet, the refused ones with the turn of the refusal, and the turn (one per prompt).
 */
export function newCycle(implement) {
  return { ...implement, cycle: randomUUID(), turn: 0, plan: null, added: [], changed: [], asked: {}, refused: {} };
}

function validCycle(c) {
  const list = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  const map = (v) => v && typeof v === 'object' && !Array.isArray(v);
  return typeof c.cycle === 'string' && Number.isInteger(c.turn) && (c.plan === null || (map(c.plan) && list(c.plan.files)))
    && list(c.added) && list(c.changed) && map(c.asked) && map(c.refused);
}

export function newState({ workflow, sessionId, projectDir, outputDir, portalUrl, transcriptPath, pluginVersion, how, implement = null, note = null, last = null }) {
  const now = new Date().toISOString();
  return {
    version: STATE_VERSION,
    workflow,
    ...(workflow === 'implement' ? { implement } : {}),
    ...(last ? { last } : {}),
    ...(note ? { note } : {}),
    sessionId,
    projectDir: path.resolve(projectDir),
    outputDir: outputDir ? path.resolve(projectDir, outputDir) : null,
    portalUrl: portalUrl || null,
    transcriptPath: transcriptPath || null,
    pluginVersion: pluginVersion || null,
    startedBy: how,
    since: now,
  };
}

/**
 * The last Kronos workflow of a conversation, from its transcript, or null. Two kinds of record count: the participant's
 * typed command, and Claude Code's record of the skills it keeps in the conversation after /compact (a fork copies only
 * what follows the last compaction). Tool results and Claude's own text never count. A typed /kronos:exit that comes last
 * gives null; in Claude Code's record of the skills it does not count, so an unclear order keeps the protection. The
 * transcript's layout is Claude Code's and not documented; the plugin's tests show it for 2.1.351.
 */
export function workflowInTranscript(transcriptPath) {
  let text;
  try {
    text = readFileSync(transcriptPath, 'utf8');
  } catch {
    return null;
  }
  if (!text.includes('kronos:')) return null;
  let found = null;
  for (const line of text.split('\n')) {
    if (!line.includes('kronos:')) continue;
    try {
      const r = JSON.parse(line);
      const c = r?.message?.content;
      if (r.type === 'user' && !r.isMeta && typeof c === 'string') {
        const m = /<command-name>\/kronos:(integrate|check|implement|exit)<\/command-name>/.exec(c);
        if (m) found = m[1];
      }
      if (r.type === 'attachment' && r.attachment?.type === 'invoked_skills' && Array.isArray(r.attachment.skills)) {
        for (const skill of r.attachment.skills) {
          const m = /^kronos:(integrate|check|implement)$/.exec(skill?.name ?? '');
          if (m) found = m[1];
        }
      }
    } catch {
      /* not a record */
    }
  }
  return found === 'exit' ? null : found;
}

/**
 * Removes state that can no longer protect anything: sessions whose transcript is gone (they cannot be resumed), damaged
 * files and stale temporary files. Only files older than a week are touched, so a running session never loses its state.
 */
export function cleanup(dataDir, now = Date.now(), keepMs = 7 * DAY) {
  const removed = [];
  const root = path.join(dataDir, 'sessions');
  let projects = [];
  try {
    projects = readdirSync(root);
  } catch {
    return removed;
  }
  for (const project of projects) {
    const dir = path.join(root, project);
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        const age = now - statSync(file).mtimeMs;
        let obsolete = false;
        if (name.endsWith('.tmp')) obsolete = age > DAY;
        else if (name.endsWith('.pending')) obsolete = age > keepMs;
        else if (name.endsWith('.json') && age > keepMs) {
          let s = null;
          try {
            s = JSON.parse(readFileSync(file, 'utf8'));
          } catch {
            /* damaged */
          }
          obsolete = !s?.transcriptPath || !exists(s.transcriptPath);
        }
        if (obsolete) {
          unlinkSync(file);
          removed.push(path.join(project, name));
        }
      } catch {
        /* another session may be working on it */
      }
    }
    try {
      rmdirSync(dir); // only when empty
    } catch {
      /* not empty */
    }
  }
  return removed;
}

function exists(p) {
  try {
    statSync(p);
    return true;
  } catch {
    return false;
  }
}
