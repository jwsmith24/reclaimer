// What you are getting better at, and what comes next.
import { levelFor, MAX_LEVEL, perksOf } from '../../core/skills';
import { holds } from '../../core/interact';
import { SKILLS, type SkillId } from '../../core/types';
import { config, localPlayer, setUi, useGame, useUi } from '../store';
import { Modal } from './Panels';

const SHOWN = 3;

function Skill({ id }: { id: SkillId }) {
  const xp = useGame((s) => localPlayer(s)!.xp[id]);
  const s = useGame((x) => x);
  const { name, how } = config.skills.skills[id];
  const level = levelFor(xp, config);
  const { xpForLevel } = config.skills;
  const [from, to] = [xpForLevel[level - 1], xpForLevel[level]];
  // What nobody has shown you yet isn't given away.
  const next = perksOf(id, config).filter((p) => p.level > level && holds(p.when, s)).slice(0, SHOWN);
  return (
    <section className="skill">
      <div className="skill-head">
        <span className="wo-title">{name}</span>
        <span className="skill-level">{level}</span>
      </div>
      <div className="bar wo">
        <div className="bar-fill" style={{ width: `${to ? ((xp - from) / (to - from)) * 100 : 100}%` }} />
        <div className="bar-text">{level === MAX_LEVEL(config) ? 'As good as it gets' : `${xp - from} / ${to - from}`}</div>
      </div>
      <p className="hint">{how}</p>
      {next.map((p) => (
        <div key={p.text} className="skill-next">
          <span className="skill-at">{p.level}</span> {p.text}
        </div>
      ))}
    </section>
  );
}

export function SkillsPanel() {
  const open = useUi((u) => u.skillsOpen);
  if (!open) return null;
  return (
    <Modal title="Skills" onClose={() => setUi({ skillsOpen: false })} wide>
      <div className="skills">
        {SKILLS.map((id) => (
          <Skill key={id} id={id} />
        ))}
      </div>
    </Modal>
  );
}
