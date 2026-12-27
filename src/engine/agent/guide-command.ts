import { GUIDE } from './guide';

export interface GuideResult {
  summary: string;
  guide: string;
}

export function guide(): GuideResult {
  return { summary: GUIDE, guide: GUIDE };
}
