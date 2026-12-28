// Quests start as notices on the board, or with word there of a lost pack. Steps only ever move forward, so losing
// the key again does not undo having found it. What is to be handed over is another matter: it has to be there.
import type { GameConfig } from './config';
import { bagCount } from './bag';
import { isMaterial } from './types';
import type { GameState, ItemId, PlayerEntity, Quest, QuestGoal, QuestStep, Rumor } from './types';
import { dist, type World } from './world';

export const stepNeeds = (g: QuestGoal) => (g.type === 'jobs' ? g.ids.length : g.type === 'slain' ? g.count : g.type === 'carrying' ? (g.count ?? 1) : 1);
export const stepDone = (s: QuestStep) => s.have >= s.need;

/** The step to work on now: the first unfinished one after everything already done, so skipped steps stay skipped. */
export function currentStep(q: Quest): number {
  if (q.inOrder) return Math.max(0, q.steps.findIndex((s) => !stepDone(s)));
  const last = q.steps.map(stepDone).lastIndexOf(true);
  return Math.min(last + 1, q.steps.length - 1);
}

/** Everything there is to do for somebody. All but the first is waiting to be taken on. */
export const storyQuests = (cfg: GameConfig): Quest[] =>
  cfg.quests.map(({ id, name, lead, kind, from, reward, takes, repeat, starts, steps }) => ({
    id,
    name,
    lead,
    kind,
    from,
    reward,
    takes,
    repeat,
    inOrder: steps.at(-1)!.doneWhen.type === 'paid',
    status: starts ? ('active' as const) : ('offered' as const),
    steps: steps.map((s) => ({ text: s.text, goal: s.doneWhen, have: 0, need: stepNeeds(s.doneWhen) })),
  }));

/** Whether somebody only has to be shown that it is done. */
export const isPayable = (q: Quest, who: string) => {
  const last = q.steps[q.steps.length - 1];
  return q.status === 'active' && last.goal.type === 'paid' && last.goal.who === who && q.steps.slice(0, -1).every(stepDone);
};

/** Whether a quest is short of this, and it is sure to be found. That goes on until the step after it is done, since it may be lost again. */
export const isSought = (item: ItemId, state: GameState, p: PlayerEntity, cfg: GameConfig, world: World) =>
  state.quests.some((q) => q.status === 'active' && q.steps.some(({ goal: g }, i) => g.type === 'carrying' && g.sure && g.item === item && currentStep(q) <= i + 1 && goalProgress(g, state, p, cfg, world) < stepNeeds(g)));

/** What word of a dropped pack opens. */
export const packQuest = (r: Rumor): Quest => ({
  id: `quest-${r.pointsTo}`,
  name: 'Your Lost Pack',
  kind: 'pack',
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
    case 'carrying':
      return Math.min(stepNeeds(g), bagCount(p.bag, g.item) + (isMaterial(g.item) ? state.stash[g.item] : 0));
    case 'wearing':
      return +!!p.equipment[g.slot];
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
    case 'slain':
      // They are counted as they fall. But of a pack, those that will never get up again count whenever that was.
      return g.pack ? Math.min(g.count, Object.values(state.entities).filter((e) => e.type === 'enemy' && e.packId === g.pack && e.state === 'dead' && e.respawnAt === null).length) : 0;
    case 'paid':
      return 0;
    case 'recovered':
      return +!state.entities[g.entityId];
  }
}
