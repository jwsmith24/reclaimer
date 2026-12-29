// What you are getting better at, what it has brought so far, and what comes next.
import { useEffect, useState, type ReactNode } from 'react';
import { levelFor, MAX_LEVEL, perksOf, type Perk, type PerkKind } from '../../core/skills';
import { holds } from '../../core/interact';
import { SKILLS, type GameState, type SkillId } from '../../core/types';
import { config, gameStore, localPlayer, onGameEvent, setUi, useGame, useUi } from '../store';
import { MAT_ICON } from './Frames';
import { CloverIcon, EnergyPotionIcon, HammerIcon, HealthPotionIcon, HeartwoodIcon, LockIcon, PeltIcon, PickaxeIcon, PurseIcon, SatchelIcon, SprintIcon } from './icons';
import { Modal } from './Panels';

export const SKILL_ICON: Record<SkillId, ReactNode> = { woodcutting: MAT_ICON.ironAxe, mining: <PickaxeIcon />, smithing: <HammerIcon />, crafting: <PeltIcon />, alchemy: <HealthPotionIcon />, fishing: MAT_ICON.fishingRod };
const PERK_ICON: Record<Exclude<PerkKind, 'recipe'>, ReactNode> = {
  lucky: <CloverIcon />,
  yield: <SatchelIcon />,
  clean: <HeartwoodIcon />,
  windfall: MAT_ICON.wood,
  rich: MAT_ICON.ore,
  thrift: <PurseIcon />,
  quick: <SprintIcon />,
  arrows: MAT_ICON.arrow,
  potions: <EnergyPotionIcon />,
  sooner: <HealthPotionIcon />,
  bite: MAT_ICON.fishingRod,
  double: MAT_ICON.trout,
  rare: MAT_ICON.moonfin,
};

/** What a perk is to the player: a recipe home has not sent the anvil for doesn't say what it is. */
export function perkShown(p: Perk, s: GameState) {
  if (!holds(p.when, s)) return { icon: <LockIcon />, name: 'Secret recipe', text: 'Send home all the heartwood to unlock it' };
  return { icon: p.kind === 'recipe' ? MAT_ICON[p.item!] : PERK_ICON[p.kind], name: p.name, text: p.text };
}

/** How far a skill is toward its next level. */
function progress(id: SkillId, xp: number) {
  const { xpForLevel } = config.skills;
  const level = levelFor(xp, config);
  const [from, to] = [xpForLevel[level - 1], xpForLevel[level]];
  return { level, full: level === MAX_LEVEL(config), part: to ? (xp - from) / (to - from) : 1, text: to ? `${xp - from} / ${to - from} XP` : 'Max level', next: perksOf(id, config).find((p) => p.level > level) };
}

function Tab({ id, on, pick }: { id: SkillId; on: boolean; pick: () => void }) {
  const { level, part } = progress(id, useGame((s) => localPlayer(s)!.xp[id]));
  return (
    <button className={`skill ${on ? 'on' : ''}`} aria-pressed={on} onClick={pick}>
      <span className="skill-icon">{SKILL_ICON[id]}</span>
      <span className="skill-name">{config.skills.skills[id].name}</span>
      <span className="skill-level">{level}</span>
      <span className="skill-line" style={{ width: `${part * 100}%` }} />
    </button>
  );
}

function Track({ id }: { id: SkillId }) {
  const s = useGame((x) => x);
  const { level, part, text } = progress(id, localPlayer(s)!.xp[id]);
  const perks = perksOf(id, config);
  const next = perks.find((p) => p.level > level)?.level;
  return (
    <>
      <div className="bar wo skill-bar">
        <div className="bar-fill" style={{ width: `${part * 100}%` }} />
        <div className="bar-text">{text}</div>
      </div>
      <p className="hint">{config.skills.skills[id].how}</p>
      <ol className="perks">
        {perks.map((p) => {
          const { icon, name, text } = perkShown(p, s);
          return (
            <li key={`${p.level} ${p.name}`} className={`perk ${p.level <= level ? 'got' : p.level === next ? 'next' : ''}`}>
              <span className="perk-level">{p.level}</span>
              <span className="perk-icon">{icon}</span>
              <span className="perk-says">
                <b>{name}</b>
                <span>{text}</span>
              </span>
              {p.level <= level ? <span className="perk-state">✓</span> : p.level === next && <span className="perk-state">Next</span>}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** The skill last worked at is the one to open on. */
let last: SkillId = 'woodcutting';
onGameEvent((e) => {
  if (e.type === 'xp' && e.entityId === gameStore.get()?.playerId) last = e.skill;
});

export function SkillsPanel() {
  const open = useUi((u) => u.skillsOpen);
  return open ? <Skills /> : null;
}

function Skills() {
  const [chosen, choose] = useState(last);
  return (
    <Modal title="Skills" onClose={() => setUi({ skillsOpen: false })} wide>
      <div className="skills">
        {SKILLS.map((id) => (
          <Tab key={id} id={id} on={id === chosen} pick={() => choose(id)} />
        ))}
      </div>
      <Track id={chosen} />
    </Modal>
  );
}

const XP_MS = 5000;

/** While you work, and for a little after: how far off the next level is, and what it brings. */
export function XpBar() {
  const [now, setNow] = useState<{ skill: SkillId; gained?: number; key: number } | null>(null);
  useEffect(
    () =>
      onGameEvent((e) => {
        if (e.type === 'xp' && e.entityId === gameStore.get()?.playerId) setNow((n) => ({ skill: e.skill, gained: e.amount, key: (n?.key ?? 0) + 1 }));
        if (e.type === 'blow' && (e.kind === 'chop' || e.kind === 'mine') && e.entityId === gameStore.get()?.playerId) setNow((n) => ({ skill: e.kind === 'chop' ? 'woodcutting' : 'mining', key: (n?.key ?? 0) + 1 }));
      }),
    [],
  );
  useEffect(() => {
    if (!now) return;
    const t = setTimeout(() => setNow(null), XP_MS);
    return () => clearTimeout(t);
  }, [now]);
  const s = useGame((x) => x);
  if (!now) return null;
  const { level, part, text, next } = progress(now.skill, localPlayer(s)!.xp[now.skill]);
  const brings = next && perkShown(next, s);
  return (
    <div className={`xp-bar ${now.gained ? '' : 'working'}`}>
      <div className="xp-head">
        <span className="skill-icon">{SKILL_ICON[now.skill]}</span>
        <span>
          {config.skills.skills[now.skill].name} {level}
        </span>
        {now.gained && (
          <span key={now.key} className="xp-gained">
            +{now.gained} XP
          </span>
        )}
        <span className="dim">{text}</span>
      </div>
      <div className="xp-line">
        <span style={{ width: `${part * 100}%` }} />
      </div>
      {next && brings && (
        <div className="xp-next">
          Level {next.level}: {brings.icon} {brings.name}
        </div>
      )}
    </div>
  );
}
