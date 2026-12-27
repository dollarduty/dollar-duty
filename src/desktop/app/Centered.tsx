// A single centred card for a launch or error message: the signed-out and starting states, Reading's unsupported
// browser message, and the desktop error boundary.
import type { ReactNode } from 'react';
import { Stack } from '../kit';

export function Centered({ children }: { children: ReactNode }) {
  return (
    <Stack style={{ height: '100%', alignItems: 'center', justifyContent: 'center', padding: 40 }}>
      <Stack
        style={{
          width: 460,
          maxWidth: '100%',
          backgroundColor: 'var(--d-card)',
          borderRadius: 8,
          padding: 30,
          boxShadow: 'var(--d-elevation-1)',
        }}
      >
        {children}
      </Stack>
    </Stack>
  );
}
