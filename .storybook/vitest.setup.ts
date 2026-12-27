// The story project of `npm test` (vite.config.ts): each story renders with the same annotations as in Storybook,
// axe included, and its play() runs as the test.
import * as a11y from '@storybook/addon-a11y/preview';
import { setProjectAnnotations } from '@storybook/react-vite';
import * as preview from './preview';

setProjectAnnotations([a11y, preview]);
