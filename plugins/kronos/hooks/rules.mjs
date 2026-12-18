// Rules of the Kronos guard for one tool call in a protected session. No values of secrets ever leave this module.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const OUTPUT_FILES = ['kronos-configuration.json', 'kronos-findings.md'];
const KRONOS_FILES = new Set([...OUTPUT_FILES, 'kronos-validation.json']);
const MAX_SCAN_BYTES = 8 * 1024 * 1024;
const win = process.platform === 'win32';

/** Tools that read, search, ask or track. Writing tools are added for /kronos:integrate and /kronos:implement. Everything else is refused. */
const READING_TOOLS = ['Read', 'Grep', 'Glob', 'AskUserQuestion', 'TodoWrite', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate',
  'ToolSearch', 'EnterPlanMode', 'ExitPlanMode'];
export const TOOLS = {
  integrate: new Set([...READING_TOOLS, 'Write', 'Edit']),
  check: new Set(READING_TOOLS),
  implement: new Set([...READING_TOOLS, 'Write', 'Edit']),
};

/**
 * Parts of a project that /kronos:implement never changes, also with approval: Git's data and hooks, the settings and
 * instructions of Claude Code and of editors, which could change what runs or what is allowed later.
 */
const TOOLING = new Set(['.git', '.claude', '.vscode', '.idea', '.devcontainer', '.mcp.json', 'claude.md', 'claude.local.md']);

const norm = (p) => (win ? p.toLowerCase() : p);
const same = (a, b) => norm(a) === norm(b);
const within = (p, dir) => {
  if (!dir) return false;
  const r = path.relative(norm(dir), norm(p));
  return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
};
const strictlyInside = (p, dir) => within(p, dir) && !same(path.resolve(p), path.resolve(dir));

/** The real path of p; for a path that does not exist yet, the real path of its nearest existing parent plus the rest. */
export function realPath(p) {
  const abs = path.resolve(p);
  let rest = [];
  let cur = abs;
  for (;;) {
    try {
      return path.join(realpathSync.native(cur), ...rest);
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return abs;
      rest = [path.basename(cur), ...rest];
      cur = parent;
    }
  }
}

/** Device, stream and UNC forms that hide where a path leads. */
function oddPath(p) {
  if (typeof p !== 'string' || p === '' || p.includes('\0')) return 'the path is empty or not plain text';
  if (/^[\\/]{2}/.test(p)) return 'network and device paths are not used';
  const body = win && /^[A-Za-z]:/.test(p) ? p.slice(2) : p;
  if (win && /[:*?"<>|]/.test(body)) return 'the path has characters that Windows treats specially (streams, wildcards)';
  return null;
}

/** Folders that are never read: Claude Code's own data, the plugin's state, and the usual homes of credentials. */
function forbiddenRoots(ctx) {
  const home = os.homedir();
  return [ctx.claudeDir ?? path.join(home, '.claude'), ctx.dataDir, ...['.ssh', '.aws', '.azure', '.kube', '.docker', '.gnupg',
    path.join('.config', 'gcloud'), path.join('.config', 'gh')].map((d) => path.join(home, d))].filter(Boolean);
}

const SECRET_NAME = /^(\.env.*|.*\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk)|.*(secret|credential).*|id_(rsa|dsa|ecdsa|ed25519).*|\.git|\.netrc|_netrc|\.npmrc|\.pypirc|\.pgpass|\.git-credentials|\.htpasswd|\.dockercfg)$/i;

/** True when a part of the path below its root has a name that usually holds secrets. */
export function secretName(p, root) {
  const rel = root && within(p, root) ? path.relative(root, p) : path.basename(p);
  return rel.split(/[\\/]+/).some((part) => SECRET_NAME.test(part));
}

const PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, // a signed JWT
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/,
  /\b(AKIA|ASIA)[0-9A-Z]{16}\b/,
  /"private_key(_id)?"\s*:\s*"[^"]/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}\b/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bsk-[A-Za-z0-9_-]{20,}\b/,
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]+:[^\s/@'"]+@/i, // user and password inside an address
];
const KEY = String.raw`[A-Za-z0-9_.-]*?(?:password|passwd|pwd|passphrase|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|signing[_-]?key|encryption[_-]?key|management[_-]?key|credentials?)`;
const QUOTED = new RegExp(String.raw`(?:^|[^A-Za-z0-9])${KEY}["']?\s*(?::|=(?![=>]))\s*["']([^"'\r\n]*)["']`, 'i');
const BARE = new RegExp(String.raw`(?:^|[^A-Za-z0-9])${KEY}\s*(?::|=(?![=>]))[ \t]*([^\s#;'"][^\s#;]*)`, 'i');
const CONFIG_FILE = /\.(ya?ml|properties|env|ini|toml|conf|cfg|config|txt)$|(^|[\\/])(\.env[^\\/]*|dockerfile)$/i;

function placeholder(v) {
  v = v.trim();
  return v.length < 4 || /\s/.test(v) || /^(true|false|null|none|nil|undefined|required|optional)$/i.test(v)
    || /^(\$\{|\$[A-Z_]|\{\{|%|<|\[|env\(|process\.env|System\.getenv|os\.environ|getenv|\*+$|x{3,}$|\.\.\.|changeme$|change[-_]?me|your[-_]|example)/i.test(v);
}

/** Line numbers that look like secrets. The values themselves are never returned. */
export function secretLines(text, fileName = '') {
  const config = CONFIG_FILE.test(fileName);
  const lines = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (PATTERNS.some((p) => p.test(line))) return lines.push(i + 1);
    const q = QUOTED.exec(line);
    if (q && !placeholder(q[1])) return lines.push(i + 1);
    const b = config ? BARE.exec(line) : null;
    if (b && !placeholder(b[1])) lines.push(i + 1);
  });
  return lines;
}

const lineList = (lines) => (lines.length > 8 ? `${lines.slice(0, 8).join(', ')} and ${lines.length - 8} more` : lines.join(', '));

/**
 * Files that a file manager puts into a folder that a person opens: Finder (.DS_Store), Windows Explorer (Thumbs.db,
 * desktop.ini) and KDE Dolphin (.directory). Only these exact names count, and only as a plain file with one name; a
 * link, a folder or a hard link with such a name still counts as another entry. They are never written: only the two
 * output files may be.
 */
const OS_METADATA = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '.directory']);

export function osMetadata(dir, name) {
  if (!OS_METADATA.has(name)) return false;
  try {
    const l = lstatSync(path.join(dir, name));
    return l.isFile() && l.nlink === 1;
  } catch {
    return false;
  }
}

/**
 * Why an output folder cannot be used, or null. It must be a real, plain folder that holds only Kronos files, apart
 * from the file managers' own files above.
 */
export function checkOutputDir(outputDir, projectDir, ctx = {}) {
  if (!outputDir) return 'no output folder is configured. Set output_dir with /plugin configure kronos@kronos-benchmark';
  const odd = oddPath(outputDir);
  if (odd) return 'the output folder cannot be used: ' + odd;
  const dir = path.resolve(projectDir, outputDir);
  if (!existsSync(dir)) return `the output folder ${dir} does not exist. Create it first`;
  if (lstatSync(dir).isSymbolicLink()) return 'the output folder is a link or junction. Use a plain folder';
  if (!statSync(dir).isDirectory()) return 'the output folder is not a folder';
  const real = realpathSync.native(dir);
  if (!same(real, dir)) {
    return `the output folder resolves to another place (a link or junction in its path, or another letter case): ${real}. Set output_dir to exactly that path`;
  }
  const project = realPath(projectDir);
  if (within(project, real)) return 'the output folder must not be the project or contain it';
  for (const root of [ctx.pluginRoot, ...forbiddenRoots(ctx)]) {
    if (root && within(real, realPath(root))) return 'the output folder must not be inside the plugin or Claude Code\'s own folders';
  }
  const others = readdirSync(real).filter((n) => !KRONOS_FILES.has(n) && !osMetadata(real, n));
  if (others.length) return `the output folder must hold only Kronos files; it also holds ${others.length} other entries`;
  return null;
}

/** Why the file may not be written, or null. Only the two output files, directly in the output folder. */
export function checkWrite(filePath, outputDir, projectDir, ctx = {}) {
  const problem = checkOutputDir(outputDir, projectDir, ctx);
  if (problem) return problem;
  const odd = oddPath(filePath);
  if (odd) return odd;
  const dir = path.resolve(projectDir, outputDir);
  const target = path.resolve(projectDir, filePath);
  if (!same(path.dirname(target), dir)) return `only ${OUTPUT_FILES.join(' and ')} directly in the output folder may be written`;
  if (!OUTPUT_FILES.includes(path.basename(target))) return `only ${OUTPUT_FILES.join(' and ')} may be written; kronos-validation.json is written by the plugin alone`;
  let l = null;
  try {
    l = lstatSync(target);
  } catch {
    return null; // a new file
  }
  if (l.isSymbolicLink()) return 'the file is a link. Remove it first';
  if (statSync(target).nlink > 1) return 'the file has other names (a hard link). Remove it first';
  if (!same(path.dirname(realpathSync.native(target)), realpathSync.native(dir))) return 'the file resolves outside the output folder';
  return null;
}

/**
 * Why a file of the project may not be changed by /kronos:implement, or null. Only a plain file inside the project, reached
 * without a link, with no name that usually holds secrets and outside the tools' own settings. Approval comes after this.
 */
export function checkProjectWrite(filePath, state, ctx = {}) {
  const odd = oddPath(filePath);
  if (odd) return odd;
  const project = path.resolve(state.projectDir);
  const target = path.resolve(project, filePath);
  const rel = path.relative(norm(project), norm(target));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return 'only files inside the project may be changed';
  const parts = path.relative(project, target).split(/[\\/]+/);
  if (parts.some((part) => TOOLING.has(part.toLowerCase()))) {
    return 'Git, Claude Code and editor settings (.git, .claude, .vscode, .idea, .devcontainer, .mcp.json, CLAUDE.md) are never changed';
  }
  if (secretName(target, project)) return 'this file may hold secrets and is not changed. Tell the team which setting to add instead';
  for (const root of [ctx.pluginRoot, ...forbiddenRoots(ctx)]) {
    if (root && within(realPath(target), realPath(root))) return 'this file is in a folder that the Kronos workflow never changes';
  }
  if (state.outputDir && within(realPath(target), realPath(state.outputDir))) return 'the output folder holds only the two output files';
  let cur = project;
  for (const part of parts) {
    cur = path.join(cur, part);
    let l = null;
    try {
      l = lstatSync(cur);
    } catch {
      break; // the rest does not exist yet
    }
    if (l.isSymbolicLink()) return 'the path goes through a link or junction, so it is not changed';
  }
  try {
    const st = lstatSync(target);
    if (!st.isFile()) return 'this is not a plain file';
    if (st.nlink > 1) return 'the file has other names (a hard link), so it is not changed';
  } catch {
    /* a new file */
  }
  if (!within(realPath(target), realPath(project))) return 'the file resolves outside the project';
  return null;
}

/** The folders that may be read in this workflow. /kronos:check reads only its own output and the plugin. */
export function readRoots(state, ctx) {
  const roots = [ctx.pluginRoot, state.outputDir];
  if (state.workflow !== 'check') roots.push(state.projectDir);
  return roots.filter(Boolean).map(realPath);
}

function checkReadPath(p, state, ctx, what) {
  const odd = oddPath(p);
  if (odd) return odd;
  const abs = path.resolve(state.projectDir, p);
  const real = realPath(abs);
  if (ctx.pluginRoot && within(real, realPath(ctx.pluginRoot))) return null; // the plugin's own published files
  for (const root of forbiddenRoots(ctx)) {
    if (within(real, realPath(root))) return `${what} is in a folder that the Kronos workflow never reads`;
  }
  const roots = readRoots(state, ctx);
  const root = roots.find((r) => within(real, r));
  if (!root) {
    return state.workflow === 'check'
      ? `/kronos:check reads only the output folder and the plugin`
      : `only the project, the output folder and the Kronos plugin may be read`;
  }
  if (secretName(real, root) || secretName(abs, path.resolve(state.projectDir))) {
    return `${what} may hold secrets and is not read. Name the setting instead of its value`;
  }
  return null;
}

const deny = (reason) => ({ deny: reason });

/** Whether a path names something directly in the output folder (the two files, or another name there that checkWrite refuses). */
function inOutputDir(filePath, state) {
  if (!state.outputDir || typeof filePath !== 'string' || oddPath(filePath)) return false;
  return same(path.dirname(path.resolve(state.projectDir, filePath)), path.resolve(state.projectDir, state.outputDir));
}

/**
 * The decision for one tool call in a protected session: { deny }, { update } (an allowed call with changed input),
 * { ask } (the participant confirms it in Claude Code's own dialog, in every permission mode), or null (allowed as it is;
 * Claude Code's own permissions still apply).
 */
export function decide(input, state, ctx) {
  const tool = input.tool_name;
  const ti = input.tool_input ?? {};
  if (!TOOLS[state.workflow].has(tool)) {
    return deny(state.workflow === 'check'
      ? `${tool} is not available during /kronos:check, which only reads`
      : `${tool} is not available during the Kronos workflow (read, search, and the two output files only)`);
  }
  if (tool === 'Read') {
    const problem = checkReadPath(ti.file_path, state, ctx, 'this file');
    if (problem) return deny(problem);
    const abs = path.resolve(state.projectDir, ti.file_path);
    if (ctx.pluginRoot && within(realPath(abs), realPath(ctx.pluginRoot))) return null; // published, checked when it is built
    let st = null;
    try {
      st = statSync(abs);
    } catch {
      return null; // Read reports the missing file itself
    }
    if (st.isDirectory()) return null;
    if (!st.isFile()) return deny('this is not a plain file (a pipe or a device), so it is not read');
    if (st.size > MAX_SCAN_BYTES) return deny('this file is too large to be checked for secrets, so it is not read');
    const lines = secretLines(readFileSync(abs, 'latin1'), abs);
    if (lines.length) {
      return deny(`this file contains values that look like secrets (line ${lineList(lines)}). It is not read, and the values are not shown. Ask the team for the names of the settings you need, never for their values`);
    }
    return null;
  }
  if (tool === 'Grep' || tool === 'Glob') {
    const problem = checkReadPath(ti.path ?? input.cwd ?? state.projectDir, state, ctx, 'this folder');
    if (problem) return deny(problem);
    const pattern = tool === 'Glob' ? ti.pattern : ti.glob;
    if (typeof pattern === 'string' && (/(^|[\\/])\.\.([\\/]|$)/.test(pattern) || path.isAbsolute(pattern) || /^[\\/]/.test(pattern))) {
      return deny('search patterns stay inside the searched folder (no absolute paths or ..)');
    }
    if (tool === 'Glob') return null; // names only
    const exclusions = '!**/.env* !**/*.pem !**/*.key !**/*.p12 !**/*.pfx !**/*.jks !**/*.keystore !**/*secret* !**/*credential* !**/.git/** !**/id_rsa* !**/id_ed25519* !**/.netrc !**/.npmrc';
    const update = { ...ti, output_mode: ti.output_mode === 'count' ? 'count' : 'files_with_matches', glob: ti.glob ? `${ti.glob} ${exclusions}` : exclusions };
    for (const k of ['-A', '-B', '-C', 'context', '-n']) delete update[k];
    return { update, reason: 'Kronos guard: search results are file names and counts only; read a file to see its content' };
  }
  if (tool === 'Write' || tool === 'Edit') {
    const source = state.workflow === 'implement' && !inOutputDir(ti.file_path, state);
    const problem = source ? checkProjectWrite(ti.file_path, state, ctx) : checkWrite(ti.file_path, state.outputDir, state.projectDir, ctx);
    if (problem) {
      const hint = state.workflow === 'integrate' && !inOutputDir(ti.file_path, state)
        ? '. Changes to the application need /kronos:implement, typed by the team at the start of a message' : '';
      return deny(problem + hint);
    }
    const text = tool === 'Write' ? ti.content : ti.new_string;
    if (typeof text !== 'string') return deny('no text to write');
    const lines = secretLines(text, ti.file_path);
    if (lines.length) return deny(`the text contains values that look like secrets (line ${lineList(lines)}). Use the names of settings only`);
    if (source) return { ask: `Kronos: /kronos:implement wants to change ${path.relative(state.projectDir, path.resolve(state.projectDir, ti.file_path))}. Approve only if this change is what you agreed to` };
    return null;
  }
  return null; // asking, task tracking, tool search, plan mode
}
