// Kronos validation of kronos-configuration.json. Kronos decides: GET /api/contract says whether the plugin and Kronos use
// the same schemas, POST /api/previews gives the findings of levels 1, 2, 4 and 5. Level 3 is the portal's import rule,
// checked here because the import happens in a browser. Nothing is sent anywhere but the approved portal, never through a
// redirect, and never a file with secret-looking lines. No level is ever "pass" unless Kronos's own answer says so.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { checkOutputDir, secretLines } from './rules.mjs';

export const CONFIGURATION = 'kronos-configuration.json';
export const EVIDENCE = 'kronos-validation.json';
export const FORMAT = 'kronos-validation/1';
const SCHEMAS = ['participant-configuration.schema.json', 'management-api.schema.json'];
const MAX_CONFIGURATION = 900 * 1024; // the portal refuses request bodies from 1 MB
const MAX_ANSWER = 8 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/i;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The approved portal's origin and one of its API addresses, or why nothing may be sent there. */
export function approvedTarget(portalUrl, apiPath) {
  if (!portalUrl) return { ok: false, reason: 'no portal address is configured (portal_url), so nothing was sent' };
  let base;
  try {
    base = new URL(portalUrl);
  } catch {
    return { ok: false, reason: 'the configured portal address is not a URL, so nothing was sent' };
  }
  if (base.username || base.password) return { ok: false, reason: 'the configured portal address contains a login, so nothing was sent' };
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && LOOPBACK.test(base.hostname))) {
    return { ok: false, reason: 'the configured portal address must use https unless it is this computer (localhost), so nothing was sent' };
  }
  const url = new URL(apiPath, base.origin + '/');
  if (url.origin !== base.origin) return { ok: false, reason: 'the address leaves the approved portal' };
  return { ok: true, origin: base.origin, url: url.href };
}

/** One request to the approved portal. A redirect is never followed: it is a failure, like no answer at all. */
async function call(portalUrl, apiPath, init, fetchImpl) {
  const target = approvedTarget(portalUrl, apiPath);
  if (!target.ok) return { ok: false, reason: target.reason };
  let res;
  try {
    res = await fetchImpl(target.url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    const code = e?.cause?.code ?? e?.name ?? 'error';
    return { ok: false, reason: `Kronos did not answer at ${target.origin} (${code})` };
  }
  if (res.status >= 300 && res.status < 400) {
    return { ok: false, reason: `Kronos at ${target.origin} answered with a redirect (HTTP ${res.status}); it was not followed` };
  }
  if (res.status !== 200) return { ok: false, reason: `Kronos at ${target.origin} answered HTTP ${res.status}` };
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > MAX_ANSWER) return { ok: false, reason: 'the answer of Kronos is too large' };
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_ANSWER) return { ok: false, reason: 'the answer of Kronos is too large' };
  return { ok: true, body, type: res.headers.get('content-type') ?? '' };
}

/** The entries of a ZIP file, read with Node.js alone. Only stored and deflated entries. */
export function zipEntries(zip) {
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a ZIP file');
  const entries = new Map();
  let p = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('damaged ZIP directory');
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const plain = zip.readUInt32LE(p + 24);
    const nameLength = zip.readUInt16LE(p + 28);
    const local = zip.readUInt32LE(p + 42);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLength);
    p += 46 + nameLength + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    entries.set(name, () => {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const raw = zip.subarray(start, start + size);
      const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_ANSWER }) : null;
      if (!data || data.length !== plain) throw new Error(`cannot read ${name}`);
      return data;
    });
  }
  return entries;
}

/** Whether the plugin and this Kronos use the same schemas, from the portal's contract download. */
async function compatibility(portalUrl, release, specVersion, fetchImpl) {
  const plugin = release?.schemas ?? null;
  const result = {
    status: 'not-checked', reason: null, configurationSpecVersions: release?.configurationSpecVersions ?? null,
    specVersion: specVersion ?? null, schemas: { plugin, kronos: null },
  };
  if (!plugin) {
    result.reason = 'the plugin has no release.json';
    return result;
  }
  const answer = await call(portalUrl, '/api/contract', { method: 'GET' }, fetchImpl);
  if (!answer.ok) {
    result.reason = answer.reason;
    return result;
  }
  try {
    const entries = zipEntries(answer.body);
    const kronos = {};
    for (const schema of SCHEMAS) {
      const name = [...entries.keys()].find((n) => n === `schemas/${schema}` || n.endsWith(`/schemas/${schema}`));
      kronos[schema] = name ? sha256(entries.get(name)()) : null;
    }
    result.schemas.kronos = kronos;
    result.status = SCHEMAS.every((s) => kronos[s] && kronos[s] === plugin[s]) ? 'same' : 'different';
    if (result.status === 'different') {
      result.reason = 'this plugin and Kronos use different schemas. Kronos\'s result below still decides; update the plugin with /plugin update kronos@kronos-benchmark';
    }
  } catch (e) {
    result.reason = `the contract of Kronos could not be read (${e.message})`;
  }
  return result;
}

// The portal's rule for numbers that a browser would change (portal/frontend json-document.ts, hasInexactNumber).
const TOKEN = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
function exactValue(number) {
  const [mantissa, exponent = '0'] = number.toLowerCase().replace('-', '').split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  const significant = digits.replace(/0+$/, '');
  return significant === '' ? '0' : `${significant}e${Number(exponent) - fraction.length + digits.length - significant.length}`;
}
export function hasInexactNumber(text) {
  return (text.match(TOKEN) ?? []).some((t) => !t.startsWith('"') && exactValue(t) !== exactValue(String(Number(t))));
}

/** Level 3: whether the portal's import opens these exact bytes in its setup pages and stores them unchanged. */
export function importCheck(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return { status: 'fail', reason: 'the file is not UTF-8 text', text: null, document: null };
  }
  if (text.startsWith('\uFEFF')) {
    return { status: 'fail', reason: 'the file starts with a byte order mark, which the portal drops, so Kronos would store other bytes. Write it without one', text, document: null };
  }
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    return { status: 'fail', reason: 'the file is not valid JSON; Kronos says where under level 1', text, document: null };
  }
  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    return { status: 'fail', reason: 'the file is not a JSON object', text, document: null };
  }
  if (hasInexactNumber(text)) {
    return { status: 'fail', reason: 'a number has so many digits that the portal\'s setup pages would round it. Write it as text if the application accepts that', text, document };
  }
  return { status: 'pass', reason: 'the portal opens it unchanged. If an application with the same application.id is saved already, the portal asks before replacing it', text, document };
}

const level = (n, name, status, by, reason) => ({ level: n, name, status, decidedBy: by, reason });

/** The seven levels from Kronos's answer (or its absence) and the import check. */
export function levelsOf(imported, kronos, why, document) {
  const errors = (kronos?.issues ?? []).filter((i) => i?.severity === 'ERROR');
  const known = kronos && typeof kronos.wellFormed === 'boolean' && typeof kronos.saveable === 'boolean';
  const notChecked = (n, name) => level(n, name, 'not-checked', 'Kronos', why);
  const old = 'this Kronos does not say it; update Kronos';
  let l1;
  let l2;
  let l4;
  let l5;
  if (!kronos) {
    [l1, l2, l4, l5] = [notChecked(1, 'Structure'), notChecked(2, 'Meaning'), notChecked(4, 'Save'), notChecked(5, 'Ready for a run')];
  } else {
    const clean = errors.length === 0;
    const wellFormed = known ? kronos.wellFormed : clean ? true : null;
    l1 = wellFormed === null ? level(1, 'Structure', 'not-checked', 'Kronos', old)
      : level(1, 'Structure', wellFormed ? 'pass' : 'fail', 'Kronos', wellFormed ? null : 'Kronos lists the findings below');
    l2 = wellFormed === null ? level(2, 'Meaning', 'not-checked', 'Kronos', old)
      : !wellFormed ? level(2, 'Meaning', 'not-checked', 'Kronos', 'Kronos checks the meaning only of the parts whose structure is right. Correct level 1 first')
        : level(2, 'Meaning', clean ? 'pass' : 'fail', 'Kronos', clean ? null : 'Kronos lists the findings below');
    const saveable = known ? kronos.saveable : clean ? true : null;
    l4 = saveable === null ? level(4, 'Save', 'not-checked', 'Kronos', old)
      : level(4, 'Save', saveable ? 'pass' : 'fail', 'Kronos', saveable
        ? (clean ? 'Kronos saves it as a finished configuration' : 'Kronos saves it, but as unfinished: correct the findings before a run')
        : 'Kronos refuses to save it: a structural finding other than a missing part, or a login header in an operation');
    const needsKey = document?.managementAuth?.type !== 'NONE';
    l5 = level(5, 'Ready for a run', clean ? 'pass' : 'fail', 'Kronos', clean
      ? `the configuration has no finding. That is not yet readiness of the application: Kronos has not checked ${needsKey ? 'the management key, entered in step Connection, nor ' : ''}whether it can reach the application at its base URL. Only the integration trial (level 6) shows ${needsKey ? 'both' : 'that'}`
      : 'a run starts only without any finding');
  }
  return [
    l1, l2,
    level(3, 'Import', imported.status, 'the plugin, by the portal\'s import rules', imported.reason),
    l4, l5,
    level(6, 'Integration trial', 'not-checked', 'Kronos', 'decided only by the integration trial in the portal'),
    level(7, 'Official benchmark', 'not-checked', 'Kronos', 'decided by Kronos when an official run starts'),
  ];
}

function resultOf(levels, kronos) {
  const [l1, , l3, l4, l5] = levels;
  if (!kronos) return 'not-verified';
  if (l3.status === 'fail') return 'not-importable';
  if (l5.status === 'pass') return 'accepted';
  if (l4.status === 'pass') return 'saveable-with-findings';
  if (l4.status === 'fail') return 'not-saveable';
  return l1.status === 'fail' ? 'not-saveable' : 'has-findings';
}

const SUMMARY = {
  'not-verified': 'NOT VERIFIED: Kronos did not check this file',
  'not-importable': 'Kronos checked it, but the portal cannot import this file unchanged',
  accepted: 'Kronos accepts it: levels 1 to 5 pass. Not checked yet: the management key, if one is used, and whether Kronos can reach the application. Only the integration trial (level 6) shows that the application works with Kronos; level 7 is decided by official runs',
  'saveable-with-findings': 'Kronos would save it, but it has findings to correct before a run',
  'not-saveable': 'Kronos would refuse to save it',
  'has-findings': 'Kronos has findings, and this Kronos does not say which levels they belong to',
};

/** Reads the configuration as it is now: a plain file, not a link and with no other names. */
function readConfiguration(file) {
  const l = lstatSync(file);
  if (l.isSymbolicLink() || !l.isFile()) throw new Error('kronos-configuration.json is not a plain file');
  if (statSync(file).nlink > 1) throw new Error('kronos-configuration.json has other names (a hard link)');
  if (l.size > MAX_CONFIGURATION) return { tooLarge: true, bytes: readFileSync(file) };
  return { tooLarge: false, bytes: readFileSync(file) };
}

function readRelease(pluginRoot) {
  try {
    return JSON.parse(readFileSync(path.join(pluginRoot, 'release.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Validates kronos-configuration.json in the output folder and writes kronos-validation.json next to it.
 * Returns the record and the message for Claude. Every earlier result is removed first, so none can describe new bytes.
 */
export async function validate({ outputDir, projectDir, portalUrl, configuredUrl, pluginRoot, workflow, ctx = {}, fetchImpl = fetch, now = () => new Date() }) {
  const problem = checkOutputDir(outputDir, projectDir, ctx);
  if (problem) return { record: null, message: `Kronos validation did not run: ${problem}. The file is NOT validated.` };
  const evidence = path.join(outputDir, EVIDENCE);
  try {
    unlinkSync(evidence);
  } catch {
    /* there was none */
  }
  const configuration = path.join(outputDir, CONFIGURATION);
  const { bytes, tooLarge } = readConfiguration(configuration);
  const hash = sha256(bytes);
  const release = readRelease(pluginRoot);
  const imported = importCheck(bytes);
  const target = approvedTarget(portalUrl, '/api/previews');
  let why = null;
  let kronos = null;
  let sent = false;
  let compat = null;
  if ((configuredUrl ?? null) !== (portalUrl ?? null)) {
    why = 'the portal address was changed after this Kronos command started, so nothing was sent. Start a new session';
  } else if (!target.ok) {
    why = target.reason;
  } else if (tooLarge) {
    why = 'the file is larger than Kronos accepts, so nothing was sent';
  } else if (imported.text === null) {
    why = 'the file is not UTF-8 text, so nothing was sent';
  } else {
    const secrets = secretLines(imported.text, CONFIGURATION);
    if (secrets.length) {
      why = `line${secrets.length > 1 ? 's' : ''} ${secrets.slice(0, 8).join(', ')} look${secrets.length > 1 ? '' : 's'} like a secret, so nothing was sent. A configuration never holds secrets: remove ${secrets.length > 1 ? 'them' : 'it'}`;
    }
  }
  if (!why) {
    compat = await compatibility(portalUrl, release, imported.document?.specVersion, fetchImpl);
    sent = true;
    const answer = await call(portalUrl, '/api/previews', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ configuration: imported.text, sampleSeedResponse: '' }),
    }, fetchImpl);
    if (!answer.ok) {
      why = answer.reason;
    } else {
      try {
        const body = JSON.parse(answer.body.toString('utf8'));
        if (!Array.isArray(body?.issues)) throw new Error('no findings');
        kronos = body;
      } catch {
        why = `the answer of Kronos at ${target.origin} is not a validation result`;
      }
    }
    if (kronos && sha256(readFileSync(configuration)) !== hash) {
      kronos = null;
      why = 'the file changed while Kronos checked it; it is checked again after its next change';
    }
  }
  const levels = levelsOf(imported, kronos, why, imported.document);
  const result = resultOf(levels, kronos);
  const issues = (kronos?.issues ?? []).map(({ severity, location, message, hint, missing }) => ({ severity, location, message, hint: hint ?? null, missing: missing ?? null }));
  const record = {
    format: FORMAT,
    result,
    summary: SUMMARY[result] + (why ? ` (${why})` : ''),
    verified: !!kronos,
    checkedAt: now().toISOString(),
    workflow,
    configuration: { file: CONFIGURATION, sha256: hash, bytes: bytes.length },
    destination: { portal: target.ok ? target.origin : null, sent, endpoints: ['GET /api/contract', 'POST /api/previews'], redirects: 'never followed' },
    compatibility: compat ?? { status: 'not-checked', reason: why, configurationSpecVersions: release?.configurationSpecVersions ?? null, specVersion: imported.document?.specVersion ?? null, schemas: { plugin: release?.schemas ?? null, kronos: null } },
    plugin: { version: release?.pluginVersion ?? null, kronosSources: release?.kronosSources ?? null },
    levels,
    issues,
  };
  writeEvidence(evidence, record);
  return { record, message: messageOf(record) };
}

function writeEvidence(file, record) {
  const text = JSON.stringify(record, null, 2) + '\n';
  try {
    writeFileSync(file, text, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    unlinkSync(file); // written meanwhile by another validation of this folder; the newest result wins
    writeFileSync(file, text, { flag: 'wx' });
  }
}

/** What Claude is told. It repeats only what the record says. */
export function messageOf(record) {
  const lines = [
    `Kronos validation of ${record.configuration.file} (SHA-256 ${record.configuration.sha256.slice(0, 12)}…, ${record.destination.portal ?? 'no portal'}): ${record.summary}.`,
    ...record.levels.map((l) => `- Level ${l.level} ${l.name}: ${l.status}${l.reason ? ` (${l.reason})` : ''}`),
  ];
  if (record.compatibility.status === 'different') lines.push(`Warning: ${record.compatibility.reason}.`);
  const shown = record.issues.slice(0, 40);
  if (shown.length) {
    lines.push('Findings of Kronos:');
    for (const i of shown) lines.push(`- ${i.severity} at ${i.location || '/'}: ${i.message}${i.hint ? ` (${i.hint})` : ''}`);
    if (record.issues.length > shown.length) lines.push(`- and ${record.issues.length - shown.length} more in ${EVIDENCE}`);
  }
  lines.push(`Plugin version: ${record.plugin.version ?? 'unknown'}.`);
  lines.push(`The plugin wrote this result to ${EVIDENCE}. Report it as it is; never call a level passed that is not "pass" here.`);
  return lines.join('\n');
}
