// The story project of `npm run test:stories` (vitest.config.ts): each story renders with the same annotations as in Storybook,
// axe included, and its play() runs as the test.
import * as a11y from '@storybook/addon-a11y/preview';
import { setProjectAnnotations } from '@storybook/react-vite';
import * as preview from './preview';
import { beforeEach } from 'vitest';

setProjectAnnotations([a11y, preview]);

// Files played in one browser window share its storage: a choice one story keeps (the inspector open) is not the next one's.
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
