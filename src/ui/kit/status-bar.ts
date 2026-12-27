// The phone's status bar color. iOS draws the status bar outside the page, in the theme-color meta, so a sheet's backdrop
// can't reach it: while a sheet is up, the color is darkened to match. Once the app runs, this is the only writer of that
// meta (index.html's inline script writes it before the app starts).
// The look sets the base color (`set`); the color shown is the base, darkened while any sheet is open. Nothing is saved
// and restored, so a color set while a sheet is up is not lost when it closes. A sheet only announces that it came up or
// went away, on its document (`ios-sheet-open`, `ios-sheet-close`); each status bar listens on the page it was made for.

/** The color darkened by the sheet's dim amount; a color that isn't #rrggbb is left as it is. */
function darkened(color: string, doc: Document): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return color;
  const alpha = Number(
    /rgba?\([^)]*,\s*([\d.]+)\)/.exec(getComputedStyle(doc.documentElement).getPropertyValue('--ios-dim'))?.[1] ?? 0.25,
  );
  const channel = (i: number) =>
    Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - alpha))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

type StatusBar = { set(color: string): void };

// One status bar per page, so installing it twice is harmless, like installIos: the second call gets the first's.
const installed = new WeakMap<Document, StatusBar>();

/** The status bar of `doc`: it shows the look's color, darkened while any sheet on that page is up. */
export function installStatusBar(doc: Document = document): StatusBar {
  const existing = installed.get(doc);
  if (existing) return existing;
  let base = '';
  let sheetsUp = 0;

  function paint() {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta || !base) return;
    meta.content = sheetsUp > 0 ? darkened(base, doc) : base;
  }

  // Each sheet announces its opening once and its closing once; the color comes back when the last one has gone.
  doc.addEventListener('ios-sheet-open', () => {
    sheetsUp++;
    paint();
  });
  doc.addEventListener('ios-sheet-close', () => {
    sheetsUp = Math.max(0, sheetsUp - 1);
    paint();
  });

  const statusBar: StatusBar = {
    /** Sets the color the page's look wants, and shows it (darkened if a sheet is up). */
    set(color: string) {
      base = color;
      paint();
    },
  };
  installed.set(doc, statusBar);
  return statusBar;
}
