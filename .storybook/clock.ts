// The day every story is told it is, fixed so a story looks the same on every run: "Today", the
// month pager and the calendar all read it. The clock starts there and keeps running, so
// a gesture that measures time between two events still sees time pass.
export const TODAY = new Date('2026-03-15T10:00:00+05:30');

const RealDate = Date;
const started = performance.now();
const now = () => TODAY.getTime() + Math.floor(performance.now() - started);

class StoryDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(now());
    else super(...(args as [string | number | Date]));
  }
  static now() {
    return now();
  }
}

/** Installs the story clock once; later calls do nothing. */
export function freezeClock() {
  if ((globalThis.Date as unknown) === StoryDate) return;
  globalThis.Date = StoryDate as DateConstructor;
}
