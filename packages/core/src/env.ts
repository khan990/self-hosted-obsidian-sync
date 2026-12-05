// Settings from the environment and from a `.env` file: where the file is looked
// for, how variables are declared and validated, and what makes an optional part
// of the project switch itself on. Node only. The declarations themselves are in
// settings.ts.

import { existsSync, readFileSync } from 'node:fs';
import * as nodePath from 'node:path';
import { parseEnv } from 'node:util';

/** Names another settings file instead of `.env` in the working directory. Read from the environment only. */
export const ENV_FILE_VARIABLE = 'VAULTSYNC_ENV_FILE';

export type Source = 'environment' | 'file';

/** The merged settings of one process, and where each value came from. */
export interface Loaded {
  values: Record<string, string>;
  sources: Record<string, Source>;
  /** The file that was read, or null when there was none. */
  file: string | null;
}

/** Settings that cannot be used. `problems` has one line per mistake; secrets are never in them. */
export class ConfigError extends Error {
  problems: string[];

  constructor(problems: string[]) {
    super(problems.join('\n'));
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

/**
 * Read the settings file and lay the process environment over it.
 *
 * The file is `.env` in the working directory, or the one named by
 * VAULTSYNC_ENV_FILE. Parent directories are not searched: a stray file further
 * up must never configure a server by accident. A variable that is present in
 * the environment always wins over the file. `process.env` is not changed.
 */
export function loadEnv(options: { cwd?: string; env?: Record<string, string | undefined> } = {}): Loaded {
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const named = env[ENV_FILE_VARIABLE]?.trim();
  let file: string | null = null;
  if (named) {
    file = nodePath.resolve(cwd, named);
    if (!existsSync(file)) throw new ConfigError([`${ENV_FILE_VARIABLE}: the file ${file} does not exist`]);
  } else {
    const candidate = nodePath.join(cwd, '.env');
    if (existsSync(candidate)) file = candidate;
  }

  const values: Record<string, string> = {};
  const sources: Record<string, Source> = {};
  if (file) {
    for (const [name, value] of Object.entries(parseEnv(readFileSync(file, 'utf8')))) {
      if (value === undefined) continue;
      values[name] = value;
      sources[name] = 'file';
    }
  }
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    values[name] = value;
    sources[name] = 'environment';
  }
  return { values, sources, file };
}

// ---------------------------------------------------------------- declarations

export interface VariableOptions<T> {
  /** One line, shown in `.env.example` and by the check command. */
  description: string;
  /** Must be set (in a section that is on). */
  required?: boolean;
  default?: T;
  /** Never shown: not in messages, not in the log, not by the check command. */
  secret?: boolean;
  /** Shown as a blank to fill in in `.env.example`, for a value most installations must give. */
  fillIn?: boolean;
}

export interface Variable<T, Always extends boolean = boolean> extends VariableOptions<T> {
  kind: string;
  /** The value, or a sentence fragment saying what is wrong with it ("is not a port number"). */
  parse(raw: string): { value: T } | { error: string };
  /** Only for types: whether reading this variable can give `undefined`. */
  readonly always?: Always;
}

type IsAlways<O> = O extends { required: true } ? true : O extends { default: {} } ? true : false;

function variable<T, const O extends VariableOptions<T>>(
  kind: string,
  options: O,
  parse: Variable<T>['parse'],
): Variable<T, IsAlways<O>> {
  return { ...options, kind, parse };
}

export function text<const O extends VariableOptions<string> & { pattern?: RegExp; hint?: string }>(
  options: O,
): Variable<string, IsAlways<O>> {
  return variable<string, O>('text', options, (raw) =>
    options.pattern && !options.pattern.test(raw) ? { error: `is not ${options.hint ?? 'valid'}` } : { value: raw },
  );
}

/** A file or folder name. Kept as written; relative names are relative to the working directory. */
export function path<const O extends VariableOptions<string>>(options: O): Variable<string, IsAlways<O>> {
  return variable<string, O>('path', options, (raw) => ({ value: raw }));
}

export function integer<const O extends VariableOptions<number> & { min: number; max: number }>(
  options: O,
): Variable<number, IsAlways<O>> {
  return variable<number, O>('integer', options, (raw) => {
    const value = Number(raw);
    if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(value) || value < options.min || value > options.max) {
      return { error: `is not a whole number from ${options.min} to ${options.max}` };
    }
    return { value };
  });
}

export function port<const O extends VariableOptions<number>>(options: O): Variable<number, IsAlways<O>> {
  return variable<number, O>('port', options, (raw) => {
    const value = Number(raw);
    return /^\d+$/.test(raw) && value >= 1 && value <= 65535 ? { value } : { error: 'is not a port number (1 to 65535)' };
  });
}

/** An `http://` or `https://` address, returned without a trailing slash. */
export function url<const O extends VariableOptions<string>>(options: O): Variable<string, IsAlways<O>> {
  return variable<string, O>('url', options, (raw) => {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return { value: raw.replace(/\/+$/, '') };
    } catch {
      // reported below
    }
    return { error: 'is not an http:// or https:// address' };
  });
}

const TRUE = ['true', '1', 'yes', 'on'];
const FALSE = ['false', '0', 'no', 'off'];

export function flag<const O extends VariableOptions<boolean>>(options: O): Variable<boolean, IsAlways<O>> {
  return variable<boolean, O>('flag', options, (raw) => {
    const lower = raw.toLowerCase();
    if (TRUE.includes(lower)) return { value: true };
    if (FALSE.includes(lower)) return { value: false };
    return { error: 'is not true or false' };
  });
}

type Variables = Record<string, Variable<unknown>>;

/** A section without its exact variable types: what the generic helpers below work with. */
export interface AnySection {
  /** Short name used in messages, e.g. `server`. */
  name: string;
  /** Heading in `.env.example` and in the check command's report. */
  title: string;
  /**
   * An optional section is off, and its part of the project is not set up at
   * all, while none of its variables is set.
   */
  optional: boolean;
  /** For an optional section: the one variable that switches it on. Without it, any of its variables does. */
  switch?: string;
  variables: Variables;
}

export interface Section<V extends Variables = Variables, Optional extends boolean = boolean> extends AnySection {
  optional: Optional;
  variables: V;
}

export function defineSection<const V extends Variables, const Optional extends boolean = false>(section: {
  name: string;
  title: string;
  optional?: Optional;
  switch?: keyof V & string;
  variables: V;
}): Section<V, Optional> {
  return { ...section, optional: (section.optional ?? false) as Optional };
}

/** What reading a section gives: each variable's value, `undefined` where it may be unset. */
export type Values<V extends Variables> = {
  [K in keyof V]: V[K] extends Variable<infer T, infer Always> ? (Always extends true ? T : T | undefined) : never;
};

// ---------------------------------------------------------------- reading

/** Empty and whitespace-only values count as not set. */
function raw(loaded: Loaded, name: string): string | undefined {
  const value = loaded.values[name]?.trim();
  return value ? value : undefined;
}

function origin(loaded: Loaded, name: string): string {
  return loaded.sources[name] === 'file' ? `from ${nodePath.basename(loaded.file ?? '.env')}` : 'from the environment';
}

/** A value as it may be shown: secrets only as "set" and their length. */
function shown(variable: Variable<unknown>, value: string): string {
  return variable.secret ? `(set, ${value.length} characters)` : JSON.stringify(value);
}

/** Whether an optional section is switched on by what is set. Other sections are always on. */
export function sectionIsOn(section: AnySection, loaded: Loaded): boolean {
  if (!section.optional) return true;
  if (section.switch) return raw(loaded, section.switch) !== undefined;
  return Object.keys(section.variables).some((name) => raw(loaded, name) !== undefined);
}

/** Everything wrong with a section's settings, one line each. Empty for a section that is off. */
export function sectionProblems(section: AnySection, loaded: Loaded): string[] {
  if (!sectionIsOn(section, loaded)) return [];
  const problems: string[] = [];
  const missing: string[] = [];
  for (const [name, variable] of Object.entries(section.variables)) {
    const value = raw(loaded, name);
    if (value === undefined) {
      if (variable.required && variable.default === undefined) missing.push(name);
      continue;
    }
    const result = variable.parse(value);
    if ('error' in result) problems.push(`${name}: ${shown(variable, value)} ${result.error} [${origin(loaded, name)}]`);
  }
  if (missing.length > 0) {
    if (section.optional) {
      const set = Object.keys(section.variables).filter((name) => raw(loaded, name) !== undefined);
      problems.push(
        `${section.name}: ${set.join(', ')} ${set.length === 1 ? 'is' : 'are'} set, so this part is switched on, ` +
          `but ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing. ` +
          `Set ${missing.length === 1 ? 'it' : 'them'}, or remove every ${section.name} variable to leave this part off.`,
      );
    } else {
      for (const name of missing) problems.push(`${name}: is required and not set`);
    }
  }
  return problems;
}

/**
 * The section's values, checked. Throws a ConfigError listing every problem.
 * For an optional section that is off the result is null, and the caller sets
 * nothing up for that part.
 */
export function readSection<V extends Variables, Optional extends boolean>(
  section: Section<V, Optional>,
  loaded: Loaded,
): Optional extends true ? Values<V> | null : Values<V>;
export function readSection(section: AnySection, loaded: Loaded): Record<string, unknown> | null {
  if (!sectionIsOn(section, loaded)) return null;
  const problems = sectionProblems(section, loaded);
  if (problems.length > 0) throw new ConfigError(problems);
  const values: Record<string, unknown> = {};
  for (const [name, variable] of Object.entries(section.variables)) {
    const value = raw(loaded, name);
    if (value === undefined) values[name] = variable.default;
    else values[name] = (variable.parse(value) as { value: unknown }).value;
  }
  return values;
}

/**
 * Things worth a line in the log that do not stop a start: a variable that looks
 * like one of ours but is not declared (usually a typo), and variables of a
 * section that is off because its switch is not set.
 */
export function notices(sections: AnySection[], loaded: Loaded, alsoKnown: string[] = []): string[] {
  const out: string[] = [];
  const declared = new Set<string>([ENV_FILE_VARIABLE, ...alsoKnown]);
  for (const section of sections) for (const name of Object.keys(section.variables)) declared.add(name);
  const unknown = Object.keys(loaded.values)
    .filter((name) => name.startsWith('VAULTSYNC_') && !declared.has(name))
    .sort();
  if (unknown.length > 0) {
    out.push(
      `${unknown.join(', ')} ${unknown.length === 1 ? 'is not a setting' : 'are not settings'} this version knows ` +
        'and will be ignored. Check the spelling against .env.example.',
    );
  }
  for (const section of sections) {
    if (!section.optional || !section.switch || sectionIsOn(section, loaded)) continue;
    const stray = Object.keys(section.variables).filter((name) => raw(loaded, name) !== undefined);
    if (stray.length > 0) {
      out.push(
        `${stray.join(', ')} ${stray.length === 1 ? 'is' : 'are'} ignored: the ${section.name} part is off until ${section.switch} is set.`,
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------- reporting

export interface Report {
  ok: boolean;
  text: string;
}

/** What the check command prints: the file, each section on or off, each variable, and every problem. */
export function describe(sections: AnySection[], loaded: Loaded, alsoKnown: string[] = []): Report {
  const lines: string[] = [loaded.file ? `Settings file: ${loaded.file}` : 'Settings file: none found (.env in this folder)', ''];
  const problems: string[] = [];
  for (const section of sections) {
    const on = sectionIsOn(section, loaded);
    lines.push(`${section.title}${section.optional ? ` (optional): ${on ? 'on' : 'off'}` : ''}`);
    for (const [name, variable] of Object.entries(section.variables)) {
      const value = raw(loaded, name);
      let state: string;
      if (value !== undefined) state = `${shown(variable, value)}  [${origin(loaded, name)}]`;
      else if (variable.default !== undefined) state = `${JSON.stringify(String(variable.default))}  [default]`;
      else state = 'not set';
      lines.push(`  ${name} = ${state}`);
    }
    problems.push(...sectionProblems(section, loaded));
    lines.push('');
  }
  for (const notice of notices(sections, loaded, alsoKnown)) lines.push(`Note: ${notice}`);
  if (problems.length > 0) {
    lines.push('Problems:');
    for (const problem of problems) lines.push(`  ${problem}`);
  } else {
    lines.push('No problems found.');
  }
  return { ok: problems.length === 0, text: lines.join('\n') };
}

/**
 * The contents of `.env.example`: every declared variable once, under its
 * section. Values to fill in are present and blank; everything else, and every
 * variable of an optional section, is commented out.
 */
export function exampleFile(sections: AnySection[]): string {
  const lines = [
    '# VaultSync settings.',
    '#',
    '# Copy this file to .env, fill in the blank values, and run `yarn env:check`.',
    '# The server and the headless client read .env from the folder they are started in.',
    '# A variable set in the real environment wins over this file.',
    '# Keep to plain NAME=value lines without quotes, so other tools read the file the same way.',
    '# .env is ignored by Git. It usually holds a password: keep it readable only by you (chmod 600 .env).',
  ];
  for (const section of sections) {
    lines.push('', `# ---- ${section.title}${section.optional ? ' (optional)' : ''} ----`);
    if (section.optional) {
      lines.push(
        section.switch
          ? `# Off unless ${section.switch} is set. While it is off, nothing for this part is set up.`
          : '# Off unless one of these is set. While it is off, nothing for this part is set up.',
      );
    }
    for (const [name, variable] of Object.entries(section.variables)) {
      lines.push('', `# ${variable.description}`);
      if (variable.default !== undefined) lines.push(`# Default: ${variable.default}`);
      else if (variable.required) lines.push(section.optional ? '# Required when this part is on.' : '# Required.');
      const blank = variable.fillIn && !section.optional;
      lines.push(blank ? `${name}=` : `# ${name}=${variable.default ?? ''}`);
    }
  }
  return lines.join('\n') + '\n';
}
