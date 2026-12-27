// The launch screen (launch-screen.tsx) at each of its moments, and the notice over the numbers after a launch offline.
// Which moment shows when is tested in test/shell/launch.test.ts.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { OfflineNotice } from '../../tabs/budget/offline-notice';
import { useDevice } from '../../context';
import { demoLoader, type Loaded } from '../../fixtures/screen';
import { Providers } from '../../fixtures/providers';
import { useDark } from '../use-dark';
import { LaunchScreen, type LaunchScreenProps } from './launch-screen';

/** In the look the story is shown in, as use-launch.tsx has it. */
function InTheme(props: Omit<LaunchScreenProps, 'theme'>) {
  const [dark] = useDark(useDevice().settings);
  return <LaunchScreen {...props} theme={dark ? 'dark' : 'light'} />;
}

const meta = {
  title: 'Shell/Launch',
  component: InTheme,
  args: {
    up: 'checking',
    leaving: null,
    mood: 'watch',
    words: { said: 'Checking for changes…' },
    open: 3,
    still: false,
    onSaved: fn(),
    onRetry: fn(),
  },
  loaders: [async () => ({ app: await demoLoader() })],
  render: (args, { loaded }) => {
    const { budgets, device } = loaded.app as Loaded;
    return (
      <Providers budgets={budgets} device={device}>
        {() => <InTheme {...args} />}
      </Providers>
    );
  },
  parameters: { moneyAudit: false },
} satisfies Meta<typeof InTheme>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Checking: Story = {};

export const Slow: Story = {
  args: { up: 'slow', mood: 'doze', words: { said: 'Still checking with Dropbox…' } },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Show saved numbers' }));
    await expect(args.onSaved).toHaveBeenCalledOnce();
  },
};

export const FirstOpen: Story = {
  args: {
    up: 'reading',
    mood: 'eager',
    words: { said: 'Reading your budget…', more: 'Only the first time takes this long.' },
    onSaved: undefined,
  },
};

export const FirstOpenWithoutDropbox: Story = {
  args: {
    up: 'fails',
    mood: 'hopeful',
    words: { said: 'Can’t reach Dropbox. Your budget will open when you’re back online.' },
    onSaved: undefined,
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Try Again' }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};

const close = fn();
export const SavedNumbers: Story = {
  render: () => (
    <OfflineNotice
      status={{ kind: 'error', problem: { kind: 'offline' }, lastSync: Date.now() - 3 * 3_600_000 }}
      onClose={close}
    />
  ),
  play: async ({ canvasElement }) => {
    const notice = await within(canvasElement).findByRole('alert');
    await expect(notice).toHaveTextContent('3 h ago');
    await userEvent.click(within(notice).getByRole('button', { name: 'Dismiss' }));
    await expect(close).toHaveBeenCalled();
  },
};
