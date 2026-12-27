// Shapes the agent commands take and return: plain JSON-able values, plus a short human summary in the budget's own words.
import type { Budgets, OpenBudget } from '../budget/session';
import type { Change } from '../budget/changes';
import type { Target } from '../budget/model';

/** The budget folder storage the agent needs for its sidecar files beside the budget. */
export interface AgentIO {
  list(path: string): Promise<string[]>;
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  create(path: string, content: string): Promise<void>;
}

/** What the host hands every agent command: the open budget and the folder its sidecar files live in. */
export interface AgentContext {
  budget: OpenBudget;
  io: AgentIO;
  /** The budgets' change feed (Budgets.watch), whose receipts say whether a sync took a write. */
  watch: Budgets['watch'];
  /** Current time as an ISO string, for sidecar stamps; the host's clock by default. */
  now?: () => string;
  /** Set while several writes are made as one (write-group.ts): each then leaves the backup, sync and undo record to the group. */
  group?: WriteGroup;
}

/** What the writes of one group share: one backup, one undo batch, one sync, one write of the targets. */
export interface WriteGroup {
  batch: string;
  /** This device's sidecar as the group's writes have it so far, and the other devices' import keys. */
  sidecar: AgentSidecar;
  othersImports: AgentSidecar['imports'];
  /** What each write recorded to undo it, in order. */
  steps: UndoBatch[];
  /** Targets set so far, by category id. They live in a file of their own, so they are written once the budget has the rest. */
  targets: Map<string, Target | null>;
  /** Why a write failed once it had begun to change the budget: the group then keeps nothing, whoever caught the error. */
  failed?: Error;
}

export interface ImportRecord {
  batch: string;
  at: string;
  transactionId?: string;
}

export type UndoAction =
  | { kind: 'change'; change: Change; description: string }
  | { kind: 'target'; categoryId: string; target: Target | null; description: string }
  | { kind: 'engine-undo'; entry: string; description: string }
  | { kind: 'none'; description: string };

export interface UndoBatch {
  id: string;
  at: string;
  command: string;
  summary: string;
  actions: UndoAction[];
  /**
   * The budget entities this batch wrote, as the sync left them (entityVersion aside). Undo refuses when any of them
   * has changed since, so it never overwrites a later edit from another device.
   */
  written?: Record<string, Record<string, unknown>>;
  undone?: boolean;
  undoneAt?: string;
}

/** A CSV column map saved per bank name: the statement's heading for each field the import parser knows. */
export interface StatementMap {
  date: string;
  payee?: string;
  category?: string;
  memo?: string;
  amount?: string;
  outflow?: string;
  inflow?: string;
  debit?: string;
  credit?: string;
  check?: string;
  dateOrder?: 'DMY' | 'MDY' | 'YMD';
}

export interface AgentSidecar {
  version: 1;
  imports: Record<string, ImportRecord>;
  undo: UndoBatch[];
  statementMaps: Record<string, StatementMap>;
}

export interface WriteReport {
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}
