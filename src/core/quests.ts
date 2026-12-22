// Quests grow out of leads: each lead on the rumor board has one. Steps only ever
// move forward, so losing the key again does not undo having found it.
import type { GameConfig } from './config';
import { bagCount } from './bag';
import { isMaterial } from './types';
import type { GameState, PlayerEntity, Quest, QuestGoal, QuestStep, Rumor } from './types';
import { dist, type World } from './world';

export const stepNeeds = (g: QuestGoal) => (g.type === 'clues' || g.type === 'jobs' ? g.ids.length : g.type === 'carrying' ? (g.count ?? 1) : 1);
export const stepDone = (s: QuestStep) => s.have >= s.need;

/** The step to work on now: the first unfinished one after everything already done, so skipped steps stay skipped. */
export function currentStep(q: Quest): number {
  const last = q.steps.map(stepDone).lastIndexOf(true);
  return Math.min(last + 1, q.steps.length - 1);
}

/** The quest a lead opens, or null if there is nothing to follow up. */
export function questFor(r: Rumor, cfg: GameConfig): Quest | null {
  const base = { leadId: r.id, lead: r.text, status: 'offered' as const };
  if (r.source === 'death')
    return {
      ...base,
      id: `quest-${r.pointsTo}`,
      name: 'Your Lost Pack',
      steps: [{ text: 'Recover your pack from where you fell', goal: { type: 'recovered', entityId: r.pointsTo }, have: 0, need: 1 }],
    };
  const qc = cfg.quests.find((q) => q.lead === r.id);
  if (!qc) return null;
  return { ...base, id: qc.id, name: qc.name, steps: qc.steps.map((s) => ({ text: s.text, goal: s.doneWhen, have: 0, need: stepNeeds(s.doneWhen) })) };
}

/** How much of a goal is met at this moment. */
export function goalProgress(g: QuestGoal, state: GameState, p: PlayerEntity, cfg: GameConfig, world: World): number {
  switch (g.type) {
    case 'flag':
      return +state.flags[g.flag];
    case 'clues':
      return g.ids.filter((id) => state.cluesFound.includes(id)).length;
    case 'carrying':
      return Math.min(stepNeeds(g), bagCount(p.bag, g.item) + (isMaterial(g.item) ? state.stash[g.item] : 0));
    case 'near':
      return +(dist(p.pos, cfg.zone[g.place]) <= g.range);
    case 'inside':
      return +(world.below(p.pos) === g.place);
    case 'told':
      return +state.told.includes(g.talk);
    case 'jobs':
      return g.ids.filter((id) => state.jobs.includes(id)).length;
    case 'recovered':
      return +!state.entities[g.entityId];
  }
}
