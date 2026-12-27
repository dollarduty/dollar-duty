// The colour each flag is drawn in: a look.css role (--d-flag-*), which holds the phone's choice
// (src/ui/kit/flag-colors.ts) so a flag looks alike on both, and becomes a system colour in forced colours.
// Desktop YNAB 4 draws flags from images, not hex values.
export const FLAG_COLORS: Record<string, string> = {
  Red: 'var(--d-flag-red)',
  Orange: 'var(--d-flag-orange)',
  Yellow: 'var(--d-flag-yellow)',
  Green: 'var(--d-flag-green)',
  Blue: 'var(--d-flag-blue)',
  Purple: 'var(--d-flag-purple)',
};
