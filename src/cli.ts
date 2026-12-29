#!/usr/bin/env node
import { constants, realpathSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { durationInFrames, encodeTimeline } from './export.js';
import { parseScene, SceneError } from './scene.js';
import type { Scene } from './types.js';

export const MAX_SCENE_BYTES = 128 * 1024;
const HELP = [
  'Polytitle Timeline 0.3.0',
  'Usage: polytitle-timeline validate <scene.json>',
  '       polytitle-timeline export <scene.json> --out <new-file.json>',
  'Export writes timeline data, not rendered video. Exit status: 0 success, 2 error.',
].join('\n') + '\n';

type Args = { kind: 'help' | 'version' }
  | { kind: 'validate'; input: string }
  | { kind: 'export'; input: string; out: string };

export function parseCliArgs(args: string[]): Args | null {
  if (args.length === 1 && ['--help', '-h'].includes(args[0]!)) return { kind: 'help' };
  if (args.length === 1 && ['--version', '-V'].includes(args[0]!)) return { kind: 'version' };
  const [cmd, input, flag, out] = args;
  if (!input || input.startsWith('-')) return null;
  if (cmd === 'validate' && args.length === 2) return { kind: cmd, input };
  if (cmd === 'export' && args.length === 4 && flag === '--out' && out && !out.startsWith('-')) {
    return { kind: cmd, input, out };
  }
  return null;
}

class InputIssue extends Error {}

async function readProject(path: string): Promise<Scene> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
  let bytes: Buffer;
  try {
    const { size, isFile } = await file.stat().then((stat) => ({ size: stat.size, isFile: stat.isFile() }));
    if (!isFile) throw new InputIssue('Expected a regular local JSON file.');
    if (size > MAX_SCENE_BYTES) throw new InputIssue('Project JSON exceeds the 128 KiB input limit.');
    bytes = Buffer.alloc(size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (size !== offset) throw new InputIssue('Project size changed during read.');
    bytes = bytes.subarray(0, offset);
  } finally {
    await file.close();
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new InputIssue('Project must contain valid UTF-8 JSON.');
  }
  try {
    return parseScene(data);
  } catch (cause) {
    const context = cause instanceof SceneError ? ' ' + cause.message : '';
    throw new InputIssue('Project does not match the supported Polytitle Timeline scene schema.' + context);
  }
}

async function writeNewOutput(path: string, contents: string) {
  const file = await open(path, 'wx', 0o644);
  try {
    await file.writeFile(contents, { encoding: 'utf8' });
  } finally {
    await file.close();
  }
}

export async function main(args: string[]): Promise<number> {
  const opts = parseCliArgs(args);
  if (!opts) { process.stderr.write('Invalid arguments. Use --help.\n'); return 2; }
  if (opts.kind === 'help') { process.stdout.write(HELP); return 0; }
  if (opts.kind === 'version') { process.stdout.write('0.3.0\n'); return 0; }
  if (!('input' in opts)) return 2;

  let scene: Scene;
  try {
    scene = await readProject(opts.input);
  } catch (cause) {
    process.stderr.write((cause instanceof InputIssue ? cause.message : 'Could not open the local project file.') + '\n');
    return 2;
  }
  if (opts.kind === 'export') {
    try {
      await writeNewOutput(opts.out, encodeTimeline(scene));
    } catch {
      process.stderr.write('Could not write a new timeline file. Use a free path in an existing writable directory.\n');
      return 2;
    }
  }
  process.stdout.write(JSON.stringify({
    status: opts.kind === 'export' ? 'exported' : 'valid',
    schema_version: 1,
    track_count: scene.tracks.length,
    duration_in_frames: durationInFrames(scene),
  }) + '\n');
  return 0;
}

function invokedAsScript(): boolean {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); }
  catch { return false; }
}

if (invokedAsScript()) process.exitCode = await main(process.argv.slice(2));
