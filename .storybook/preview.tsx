// What every story shares: the app's stylesheet and iOS parts, the pinned day, and the toolbar that sets the look
// (Appearance), the text size (Dynamic Type), motion, direction and the phone's screen. Each story brings its own
// budget through src/ui/fixtures/providers.tsx.
import '../src/styles.css';
import type { Decorator, Preview } from '@storybook/react-vite';
import { expectAccessibleInDark } from './axe-dark';
import { contrastCss } from './contrast';
import { AUDITED, auditMoney, viewOfStory } from '../src/ui/fixtures/money-audit';
import { installIos } from '../src/ui/kit';
import { freezeClock } from './clock';
import { dynamicTypeCss, TYPE_SIZES } from './dynamic-type';

freezeClock();
installIos();

const typeStyle = document.createElement('style');
typeStyle.dataset.sb = 'dynamic-type';
typeStyle.textContent = dynamicTypeCss();
document.head.append(typeStyle);

const contrastStyle = document.createElement('style');
contrastStyle.dataset.sb = 'increase-contrast';
contrastStyle.textContent = contrastCss();
document.head.append(contrastStyle);

// Reduced motion from the toolbar. The app asks matchMedia (motion.ts, nav-stack.ts) and reads --ios-spring-duration;
// both follow the toolbar. A CSS `@media (prefers-reduced-motion)` block follows only the browser's own setting, which
// the test run sets to reduce (vitest.config.ts).
const systemMatchMedia = window.matchMedia.bind(window);
let motionOverride: 'reduce' | 'full' | null = null;
window.matchMedia = (query: string): MediaQueryList => {
  if (!motionOverride || !/prefers-reduced-motion/.test(query)) return systemMatchMedia(query);
  const matches = /reduce/.test(query) === (motionOverride === 'reduce');
  return {
    matches,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  };
};

/** The parts of each phone's screen a story's content must stay out of: the status bar and the home indicator. */
const SAFE_AREAS: Record<string, { top: number; bottom: number }> = {
  iphoneSE: { top: 20, bottom: 0 },
  iphone15: { top: 59, bottom: 34 },
  iphone16ProMax: { top: 62, bottom: 34 },
};

const withLook: Decorator = (Story, context) => {
  const { theme, contrast, typeSize, motion, dir, overlays, viewport } = context.globals as Record<string, unknown>;
  const root = document.documentElement;
  root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  root.dir = dir === 'rtl' ? 'rtl' : 'ltr';
  if (contrast === 'more') root.dataset.sbContrast = '';
  else delete root.dataset.sbContrast;
  if (typeSize && typeSize !== '1') {
    root.dataset.sbType = '';
    root.style.setProperty('--sb-type-scale', String(typeSize));
  } else {
    delete root.dataset.sbType;
    root.style.removeProperty('--sb-type-scale');
  }
  motionOverride = motion === 'reduce' || motion === 'full' ? motion : null;
  if (motionOverride === 'reduce') root.style.setProperty('--ios-spring-duration', '1ms');
  else root.style.removeProperty('--ios-spring-duration');
  const key =
    typeof viewport === 'object' && viewport && 'value' in viewport ? String(viewport.value) : String(viewport ?? '');
  const safe = overlays ? SAFE_AREAS[key] : undefined;
  return (
    <>
      <Story />
      {safe && (
        <div className="sb-safe-areas" aria-hidden="true">
          <div
            style={{
              position: 'fixed',
              insetInline: 0,
              top: 0,
              height: `${safe.top}px`,
              background: 'rgba(255, 0, 128, 0.25)',
              pointerEvents: 'none',
              zIndex: 2147483647,
            }}
          />
          <div
            style={{
              position: 'fixed',
              insetInline: 0,
              bottom: 0,
              height: `${safe.bottom}px`,
              background: 'rgba(255, 0, 128, 0.25)',
              pointerEvents: 'none',
              zIndex: 2147483647,
            }}
          />
        </div>
      )}
    </>
  );
};

const preview: Preview = {
  decorators: [withLook],
  // Every story of a screen that shows money ends by reading what it drew back against the engine
  // (src/ui/fixtures/money-audit.ts). A story that must not be audited says so with parameters.moneyAudit false.
  // Every story is checked with axe in dark as well as light (axe-dark.ts).
  afterEach: async ({ canvasElement, loaded, title, parameters }) => {
    if (AUDITED.test(title) && parameters.moneyAudit !== false) {
      const view = viewOfStory(loaded);
      if (view) await auditMoney(canvasElement, view);
    }
    await expectAccessibleInDark(parameters.a11y);
  },
  parameters: {
    layout: 'fullscreen',
    // axe runs on every story and a violation fails it. A story with a known violation turns that one rule off in
    // its own parameters.a11y.config.rules, naming the finding it waits on (src/ui/fixtures/a11y.ts).
    a11y: { test: 'error' },
    viewport: {
      options: {
        iphoneSE: { name: 'iPhone SE (375×667)', styles: { width: '375px', height: '667px' }, type: 'mobile' },
        iphone15: { name: 'iPhone 15 (390×844)', styles: { width: '390px', height: '844px' }, type: 'mobile' },
        iphone16ProMax: {
          name: 'iPhone 16 Pro Max (440×956)',
          styles: { width: '440px', height: '956px' },
          type: 'mobile',
        },
        // Desktop-sized windows: the e2e checks' window, and a small laptop's.
        desktop: { name: 'Desktop (1440×900)', styles: { width: '1440px', height: '900px' }, type: 'desktop' },
        laptop: { name: 'Small laptop (1100×760)', styles: { width: '1100px', height: '760px' }, type: 'desktop' },
      },
    },
    options: { storySort: { order: ['Foundations', 'Primitives', 'Patterns', 'Sheets', 'Screens', 'Design'] } },
  },
  initialGlobals: {
    theme: 'light',
    contrast: 'standard',
    typeSize: '1',
    motion: 'system',
    dir: 'ltr',
    overlays: false,
    viewport: { value: 'iphone15', isRotated: false },
  },
  globalTypes: {
    theme: {
      description: 'Appearance',
      toolbar: {
        title: 'Appearance',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
        dynamicTitle: true,
      },
    },
    contrast: {
      description: 'Increase Contrast',
      toolbar: {
        title: 'Contrast',
        icon: 'contrast',
        items: [
          { value: 'standard', title: 'Standard' },
          { value: 'more', title: 'Increase Contrast' },
        ],
        dynamicTitle: true,
      },
    },
    typeSize: {
      description: 'Dynamic Type',
      toolbar: { title: 'Text Size', icon: 'paragraph', items: TYPE_SIZES, dynamicTitle: true },
    },
    motion: {
      description: 'Reduce Motion',
      toolbar: {
        title: 'Motion',
        icon: 'transfer',
        items: [
          { value: 'system', title: 'As the browser' },
          { value: 'reduce', title: 'Reduce Motion' },
          { value: 'full', title: 'Full motion' },
        ],
        dynamicTitle: true,
      },
    },
    dir: {
      description: 'Text direction',
      toolbar: {
        title: 'Direction',
        icon: 'arrowrightalt',
        items: [
          { value: 'ltr', title: 'Left to right' },
          { value: 'rtl', title: 'Right to left' },
        ],
        dynamicTitle: true,
      },
    },
    overlays: {
      description: 'Status bar and home indicator',
      toolbar: {
        title: 'Safe areas',
        icon: 'outline',
        items: [
          { value: false, title: 'Hide safe areas' },
          { value: true, title: 'Show safe areas' },
        ],
        dynamicTitle: true,
      },
    },
  },
};

export default preview;
