// How many random cases a property test runs. The default run uses a fiftieth of each property's count, so the suite
// stays quick; `PROPERTY_SCALE=1 npm test` runs every property at its full count, as CI does on each push.
const SCALE = Number(process.env.PROPERTY_SCALE ?? 0.02);

/** `full` cases at the full scale, a fiftieth of them by default, and never fewer than five. */
export const runs = (full: number) => Math.max(5, Math.round(full * SCALE));
