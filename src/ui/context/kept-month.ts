// The month last used in each budget: this session's (ui-memory.ts), else the one kept past closing the app
// (engine/prefs/kept-month.ts).
import { keepMonth, keptMonths } from '../../engine/prefs/kept-month';
import type { Settings } from '../../engine/prefs';
import type { UiMemory } from './ui-memory';

export { keepMonth };
export const lastMonth = (memory: UiMemory, settings: Settings, path: string): string | null =>
  memory.pickedMonth.get(path) ?? keptMonths(settings)[path] ?? null;
