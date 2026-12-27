// The colour each flag is drawn in on the phone: a presentation choice, so it lives with the screens, not the budget.
// The colours are the palette's (src/theme/palette.ts), which also writes them as --flag-* tokens.
import { FIXED } from '../../theme/palette';

export const FLAG_COLORS: Record<string, string> = { ...FIXED.flags };
