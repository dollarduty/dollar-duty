# Phone view on real devices: what the automated checks can't see

`npm run test:responsive` (or `:quick`; neither runs on deploy) runs the phone view on every iPhone and iPad size in WebKit
(test/e2e/responsive.test.ts, devices in test/e2e/responsive/devices.ts, rules in responsive/rules.ts) and writes a
contact sheet to `reports/responsive/index.html`. Emulation stands in for the device but misses some things.
Check these on the real phone after a change to bars, sheets, the keypad, the dock or anything that turns.

## How to look at the real iPhone

The home-screen app on the iPhone 15 over USB, with Web Inspector on:
`pymobiledevice3 webinspector cdp` (in the background) exposes the page at
http://127.0.0.1:9222/json/list, and a small CDP client can `Runtime.evaluate` in it. To catch a jump that a
screenshot misses, record each frame for 1.5 s after the width changes (scrollY, safe insets through an `env()` probe,
the bar's and list's rects). `pymobiledevice3 developer dvt screenshot out.png` takes a screenshot. The Simulator and a
Safari tab often miss turning bugs that the home-screen app shows.
If evaluating times out, restart the `webinspector cdp` bridge and check that the phone isn't locked. To try new code
before deploying, bundle the module with esbuild as an IIFE and evaluate it in the page.

## The checklist

1. **Turning, for real.** The matrix plays iOS's turn as it happens: a resize, a false 59 px top inset for 300 ms,
   orientationchange, then a resize that settles it. iOS's own timing can differ. Turn the phone mid-scroll on Budget,
   with the keypad open, with the More menu open and with Add Transaction open, both ways. Bars and the month title
   should hold still, the list should keep its place, and taps should land where things are drawn.
2. **Safe areas.** WebKit has no notch, so the matrix rewrites `env(safe-area-inset-*)` to the insets in devices.ts.
   Those figures are from Apple's device metrics, written from memory. On the iPhone, check that nothing sits under the
   Dynamic Island in landscape, and that a tap on the + in landscape never starts the home gesture (the one accepted
   finding in responsive.test.ts).
3. **The system keyboard.** WebKit shows no keyboard. Tap Payee and Memo in Add Transaction: the field should stay in
   view above the keyboard, and the sheet should not jump when the keyboard comes and goes.
4. **Larger text (Dynamic Type).** The app's `-apple-system-*` fonts follow the iPhone's text size, but desktop WebKit
   doesn't, so the matrix can't run it. In Settings → Accessibility → Display & Text Size → Larger Text, go to the
   largest size and look at Budget, a register and Add Transaction. Figures should shrink before they are cut, and
   column names should stay whole.
5. **iPad Split View and Slide Over.** The matrix runs 320, 507 and 678 wide. Drag the divider on a real iPad: a width
   change with no turn must not leave the top inset held (hold-safe-top.ts lets go after 1.5 s).
6. **Pull to refresh and bounce.** Emulation doesn't scroll by touch. On Budget with every group collapsed, in both
   orientations, the list should still bounce and pull to refresh.
