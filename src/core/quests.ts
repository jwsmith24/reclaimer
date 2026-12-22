// Quests come from people, by hearing them out, and from word of a lost pack on the rumor board. Steps only ever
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
  if (q.inOrder) return Math.max(0, q.steps.findIndex((s) => !stepDone(s)));
  const last = q.steps.map(stepDone).lastIndexOf(true);
  return Math.min(last + 1, q.steps.length - 1);
}

/** Everything there is to do for somebody, waiting to be asked. */
export const storyQuests = (cfg: GameConfig): Quest[] =>
  cfg.quests.map(({ id, name, lead, inOrder, steps }) => ({
    id,
    name,
    lead,
    inOrder,
    status: 'offered' as const,
    steps: steps.map((s) => ({ text: s.text, goal: s.doneWhen, have: 0, need: stepNeeds(s.doneWhen) })),
  }));

/** What word of a dropped pack opens. */
export const packQuest = (r: Rumor): Quest => ({
  id: `quest-${r.pointsTo}`,
  name: 'Your Lost Pack',
  lead: r.text,
  leadId: r.id,
  status: 'offered',
  steps: [{ text: 'Recover your pack from where you fell', goal: { type: 'recovered', entityId: r.pointsTo }, have: 0, need: 1 }],
});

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
    case 'escorted': {
      const e = state.entities[g.who];
      const { door } = cfg.zone.crypt;
      const there = (at: { x: number; z: number }) => (g.to === 'inside' ? world.below(at) === 'crypt' : world.below(at) === 'crypt' || dist(at, door) < 16);
      return +(e?.type === 'structure' && !!e.escort && there(e.pos) && there(p.pos));
    }
    case 'told':
      return +state.told.includes(g.talk);
    case 'jobs':
      return g.ids.filter((id) => state.jobs.includes(id)).length;
    case 'built':
      return +state.buildings[g.building].built;
    case 'recovered':
      return +!state.entities[g.entityId];
  }
}
