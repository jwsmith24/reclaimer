import { useEffect, useRef, useState } from 'react';
import type { GameEvent } from '../../core/types';
import { hitAmount } from '../overlay';
import { config, gameStore, onGameEvent } from '../store';
import { MAT_NAME } from './Frames';

interface Line {
  id: number;
  text: string;
  kind: 'out' | 'in' | 'heal' | 'miss' | 'loot' | 'death' | 'warn' | 'info' | 'say';
}

const MAX_LINES = 100;

/** Who an entity is, from the reader's point of view. */
const isGoblin = (id: string) => {
  const e = gameStore.get()?.entities[id];
  return e?.type === 'enemy' && ['goblin', 'goblinArcher', 'brute'].includes(e.enemyType);
};

function nameOf(id: string): string {
  const s = gameStore.get();
  if (!s) return id;
  if (id === s.playerId) return 'You';
  const e = s.entities[id];
  return e && 'name' in e ? e.name : id;
}

function describe(e: GameEvent, me: string): Omit<Line, 'id'> | null {
  switch (e.type) {
    case 'damageDealt': {
      const src = nameOf(e.sourceId);
      const dst = e.targetId === me ? 'you' : nameOf(e.targetId);
      const what = e.ability ? `${src === 'You' ? 'Your' : `${src}'s`} ${e.ability}` : src;
      const verb = e.ability || src !== 'You' ? 'hits' : 'hit';
      return { text: `${what} ${verb} ${dst} for ${hitAmount(e.amount)}.`, kind: e.targetId === me ? 'in' : 'out' };
    }
    case 'healed':
      return Math.round(e.amount) > 0 ? { text: `Your ${e.ability} heals you for ${Math.round(e.amount)}.`, kind: 'heal' } : null;
    case 'energized':
      return { text: `Your ${e.ability} restores ${Math.round(e.amount)} energy.`, kind: 'heal' };
    case 'missed':
      if (e.text === 'Evade') return { text: `${nameOf(e.targetId)} evades your attack.`, kind: 'miss' };
      if (e.targetId !== me) return null;
      return { text: `You avoid ${nameOf(e.sourceId)}'s attack.`, kind: 'miss' };
    case 'blocked':
      if (e.sourceId === me) return { text: `${nameOf(e.targetId)} blocks your attack.`, kind: 'miss' };
      if (e.targetId !== me) return null;
      return { text: `You block ${nameOf(e.sourceId)}'s attack.`, kind: 'miss' };
    case 'castStarted':
      return { text: `${nameOf(e.entityId)} begins casting ${e.name}!${e.interruptible ? ' Kick it!' : ''}`, kind: 'warn' };
    case 'interrupted':
      return { text: `${nameOf(e.sourceId)} interrupt${e.sourceId === me ? '' : 's'} ${nameOf(e.targetId)}'s ${e.name}.`, kind: 'miss' };
    case 'howl':
      return { text: `${nameOf(e.entityId)} ${isGoblin(e.entityId) ? 'shrieks' : 'howls'} for help!`, kind: 'warn' };
    case 'died':
      return e.entityId === me ? { text: 'You die.', kind: 'death' } : { text: `${nameOf(e.entityId)} dies.`, kind: 'death' };
    case 'itemAdded':
      return e.entityId === me ? { text: `You receive ${e.count} ${MAT_NAME[e.item] ?? e.item}.`, kind: 'loot' } : null;
    case 'skillUp':
      return { text: `${config.skills.skills[e.skill].name} is now level ${e.level}.`, kind: 'info' };
    case 'sent':
      return { text: `You send ${e.count} ${MAT_NAME[e.material]} to the mage.`, kind: 'info' };
    default:
      return null;
  }
}

export function CombatLog() {
  const [lines, setLines] = useState<Line[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  useEffect(() => {
    let seq = 0;
    return onGameEvent((e) => {
      const s = gameStore.get();
      if (!s) return;
      const line = describe(e, s.playerId);
      if (!line) return;
      setLines((l) => [...l.slice(-(MAX_LINES - 1)), { id: ++seq, ...line }]);
    });
  }, []);

  // Stay scrolled to the newest line unless the reader has scrolled up.
  useEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div className="combat-log" onPointerDown={(e) => e.stopPropagation()}>
      <div className="panel-title">Combat log</div>
      <div
        className="log-lines"
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
        }}
      >
        {lines.map((l) => (
          <div key={l.id} className={`log-line log-${l.kind}`}>
            {l.text}
          </div>
        ))}
      </div>
    </div>
  );
}
