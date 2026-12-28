// A quest is only ever something the player has set out to do. Nobody hands them out.
import type { Quest, Rumor } from './types';

/** What word of a dropped pack opens. */
export const packQuest = (r: Rumor): Quest => ({
  id: `quest-${r.pointsTo}`,
  name: 'Your Lost Pack',
  lead: r.text,
  leadId: r.id,
  step: 'Recover your pack from where you fell',
  pointsTo: r.pointsTo,
  status: 'offered',
});
