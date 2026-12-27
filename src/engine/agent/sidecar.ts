// Per-device sidecar files beside the budget, in the same spirit as entries-file.ts: YNAB 4 never reads them, each
// device writes only its own, and a file that isn't ours to read is an error rather than a silent empty one.
import type { AgentContext, AgentSidecar } from './types';
import { budgetFolder, joined, sidecarPath } from './util';

export const AGENT_SIDECAR_VERSION = 1;
export const AGENT_SIDECAR_KIND = 'agent';

export function sidecarFileName(device: string): string {
  return `dollar-duty.${AGENT_SIDECAR_KIND}.${device}.json`;
}

export function emptySidecar(): AgentSidecar {
  return { version: AGENT_SIDECAR_VERSION, imports: {}, undo: [], statementMaps: {} };
}

export function deviceKey(ctx: AgentContext): string {
  const guid = ctx.budget.deviceGUID();
  if (guid) return guid;
  const letter = ctx.budget.view().device;
  if (letter) return letter;
  throw new Error('This device has not synced the budget yet. Run a command that syncs, then try again.');
}

export async function readSidecar(ctx: AgentContext): Promise<AgentSidecar> {
  if (ctx.group) return ctx.group.sidecar;
  const name = sidecarFileName(deviceKey(ctx));
  const folder = budgetFolder(ctx);
  const names = await ctx.io.list(folder);
  if (!names.includes(name)) return emptySidecar();
  let data: unknown;
  try {
    data = JSON.parse(await ctx.io.read(joined(folder, name)));
  } catch {
    throw new Error(`${name} in this budget isn’t JSON.`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new Error(`${name} in this budget isn’t a Dollar Duty sidecar.`);
  const file = data as Partial<AgentSidecar>;
  if (file.version !== AGENT_SIDECAR_VERSION) {
    throw new Error(
      `This budget’s agent sidecar was saved by a later version of Dollar Duty (version ${String(file.version)}).`,
    );
  }
  return {
    version: AGENT_SIDECAR_VERSION,
    imports: file.imports && typeof file.imports === 'object' && !Array.isArray(file.imports) ? file.imports : {},
    undo: Array.isArray(file.undo) ? file.undo : [],
    statementMaps:
      file.statementMaps && typeof file.statementMaps === 'object' && !Array.isArray(file.statementMaps)
        ? file.statementMaps
        : {},
  };
}

export async function writeSidecar(ctx: AgentContext, data: AgentSidecar): Promise<void> {
  if (ctx.group) return;
  const name = sidecarFileName(deviceKey(ctx));
  const folder = budgetFolder(ctx);
  const path = sidecarPath(ctx, name);
  const text = `${JSON.stringify({ version: AGENT_SIDECAR_VERSION, imports: data.imports, undo: data.undo, statementMaps: data.statementMaps }, null, 2)}\n`;
  if ((await ctx.io.list(folder)).includes(name)) await ctx.io.write(path, text);
  else await ctx.io.create(path, text);
}

/** The import keys of every other device's agent sidecar in this budget; a file that can't be read adds none. */
export async function importsOfOtherDevices(ctx: AgentContext): Promise<AgentSidecar['imports']> {
  if (ctx.group) return ctx.group.othersImports;
  const mine = sidecarFileName(deviceKey(ctx));
  const folder = budgetFolder(ctx);
  const out: AgentSidecar['imports'] = {};
  for (const name of await ctx.io.list(folder)) {
    if (name === mine || !name.startsWith(`dollar-duty.${AGENT_SIDECAR_KIND}.`) || !name.endsWith('.json')) continue;
    try {
      const data = JSON.parse(await ctx.io.read(joined(folder, name))) as Partial<AgentSidecar>;
      if (data?.imports && typeof data.imports === 'object' && !Array.isArray(data.imports))
        Object.assign(out, data.imports);
    } catch {
      // Another device's file mid-write or damaged: its keys are skipped, never this device's.
    }
  }
  return out;
}
