// The phone view's device table for the responsive checks (responsive.test.ts): every iPhone and iPad size the phone
// view must work at, in both orientations, as a home-screen app unless `safari` says otherwise. Adding a device is
// adding one line here.
//
// Sizes are CSS px. A home-screen app with the default status bar starts below the status bar, so its top inset is
// 0 and its height is the screen's less the bar; in landscape an iPhone hides the bar and gives the sensor housing's
// side as a left and right inset. Status bar heights and insets are from Apple's published device metrics, taken from
// memory: check a new device on the real thing (docs/responsive-manual.md).

export type Insets = { top: number; right: number; bottom: number; left: number };
export type Orientation = 'portrait' | 'landscape';
export type Shape = { width: number; height: number; insets: Insets };

export type Device = {
  id: string;
  name: string;
  kind: 'phone' | 'tablet';
  /** In Safari, with its toolbars, rather than the home-screen app. */
  safari?: boolean;
  portrait: Shape;
  landscape: Shape;
  /** Part of the quick run (npm run test:responsive:quick). */
  quick?: boolean;
};

const none: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const ins = (top: number, right: number, bottom: number, left: number): Insets => ({ top, right, bottom, left });

export const DEVICES: Device[] = [
  {
    id: 'se',
    name: 'iPhone SE',
    kind: 'phone',
    quick: true,
    portrait: { width: 375, height: 647, insets: none },
    landscape: { width: 667, height: 375, insets: none },
  },
  {
    id: 'mini',
    name: 'iPhone 13 mini',
    kind: 'phone',
    portrait: { width: 375, height: 762, insets: ins(0, 0, 34, 0) },
    landscape: { width: 812, height: 375, insets: ins(0, 50, 21, 50) },
  },
  {
    id: 'i15',
    name: 'iPhone 15',
    kind: 'phone',
    quick: true,
    portrait: { width: 393, height: 798, insets: ins(0, 0, 34, 0) },
    landscape: { width: 852, height: 393, insets: ins(0, 59, 21, 59) },
  },
  {
    id: 'i15-safari',
    name: 'iPhone 15 in Safari',
    kind: 'phone',
    safari: true,
    portrait: { width: 393, height: 659, insets: none },
    landscape: { width: 852, height: 300, insets: ins(0, 59, 0, 59) },
  },
  {
    id: 'max',
    name: 'iPhone 15 Pro Max',
    kind: 'phone',
    portrait: { width: 430, height: 878, insets: ins(0, 0, 34, 0) },
    landscape: { width: 932, height: 430, insets: ins(0, 59, 21, 59) },
  },
  {
    id: 'ipad-mini',
    name: 'iPad mini',
    kind: 'tablet',
    portrait: { width: 744, height: 1109, insets: ins(0, 0, 20, 0) },
    landscape: { width: 1133, height: 720, insets: ins(0, 0, 20, 0) },
  },
  {
    id: 'ipad-air',
    name: 'iPad Air 11″',
    kind: 'tablet',
    quick: true,
    portrait: { width: 820, height: 1156, insets: ins(0, 0, 20, 0) },
    landscape: { width: 1180, height: 796, insets: ins(0, 0, 20, 0) },
  },
  {
    id: 'ipad-pro',
    name: 'iPad Pro 13″',
    kind: 'tablet',
    portrait: { width: 1032, height: 1352, insets: ins(0, 0, 20, 0) },
    landscape: { width: 1376, height: 1008, insets: ins(0, 0, 20, 0) },
  },
  // Split View and Slide Over on an iPad Pro 13″: the app gets a slice of the screen's width at the full height. Its
  // "landscape" is the same slice with the iPad turned, so a shorter page.
  {
    id: 'split-320',
    name: 'iPad Slide Over (320)',
    kind: 'tablet',
    portrait: { width: 320, height: 1352, insets: ins(0, 0, 20, 0) },
    landscape: { width: 320, height: 1008, insets: ins(0, 0, 20, 0) },
  },
  {
    id: 'split-507',
    name: 'iPad Split View (507)',
    kind: 'tablet',
    portrait: { width: 507, height: 1352, insets: ins(0, 0, 20, 0) },
    landscape: { width: 507, height: 1008, insets: ins(0, 0, 20, 0) },
  },
  {
    id: 'split-678',
    name: 'iPad Split View (678)',
    kind: 'tablet',
    portrait: { width: 678, height: 1352, insets: ins(0, 0, 20, 0) },
    landscape: { width: 678, height: 1008, insets: ins(0, 0, 20, 0) },
  },
];

export const ORIENTATIONS: Orientation[] = ['portrait', 'landscape'];
