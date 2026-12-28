import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { controller } from '../controller';
import { gameStore, localPlayer, sendIntent, setUi, uiStore, useGame, useUi } from '../store';
import { stickView } from '../touch';
import { HammerIcon, LockIcon, MapIcon, SatchelIcon, ScrollIcon, SprintIcon, TargetIcon } from './icons';
import { promptFor, useFrameNow } from './Frames';

/**
 * Handlers for a button used in the thick of it. A finger acts as it lands: browsers send no click
 * while another finger is down, and one is usually steering.
 */
export const press = (act: () => void) => ({
  onPointerDown: (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    // Acting often takes the button away, and lifting the finger would then click whatever is behind it.
    e.currentTarget.addEventListener('touchend', (end) => end.preventDefault(), { once: true, passive: false });
    act();
  },
  onClick: (e: MouseEvent) => {
    if (!uiStore.get().touch || e.detail === 0) act();
  },
});

/** Where the thumb is steering, or a hint of where to put it. */
export function Stick() {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const [used, setUsed] = useState(false);
  useEffect(() => {
    stickView.show = (at) => {
      if (!base.current || !knob.current) return;
      if (at) setUsed(true);
      base.current.classList.toggle('held', !!at);
      base.current.style.left = at ? `${at.x}px` : '';
      base.current.style.top = at ? `${at.y}px` : '';
      knob.current.style.transform = at ? `translate(${at.dx}px, ${at.dy}px)` : '';
    };
    return () => {
      stickView.show = () => {};
    };
  }, []);
  return (
    <>
      <div className="stick" ref={base}>
        <div className="stick-knob" ref={knob} />
      </div>
      {!used && <div className="stick-hint">Drag here to move, on the right to look. Tap the ground to go there.</div>}
    </>
  );
}

/** What E does, as a button under the thumb. */
export function UseButton() {
  useFrameNow(true);
  const prompt = promptFor(gameStore.get()!);
  if (!prompt) return null;
  return (
    <button className={`use-button ${prompt.locked ? 'locked' : ''}`} {...press(() => sendIntent({ type: 'interact' }))}>
      <span>{prompt.locked ? <LockIcon /> : prompt.icon}</span> {prompt.verb}
    </button>
  );
}

/** Sprint and next target, which are a double-tap and Tab on a keyboard. */
export function MoveButtons() {
  const sprinting = useGame((s) => localPlayer(s)!.sprinting);
  return (
    <div className="stance-bar">
      <button className={`stance ${sprinting ? 'on' : ''}`} aria-pressed={sprinting} {...press(() => controller.toggleSprint())}>
        <span className="stance-icon"><SprintIcon /></span>
        <span className="stance-name">Sprint</span>
      </button>
      <button className="stance" {...press(() => sendIntent({ type: 'tabTarget' }))}>
        <span className="stance-icon"><TargetIcon /></span>
        <span className="stance-name">Target</span>
      </button>
    </div>
  );
}

/** The panels that have keys on a keyboard. */
export function TouchMenu() {
  const { bagOpen, questsOpen, skillsOpen, mapOpen, helpOpen } = useUi((u) => u);
  const shut = { bagOpen: false, questsOpen: false, skillsOpen: false, mapOpen: false, helpOpen: false, panel: null };
  const items = [
    ['Bag', <SatchelIcon />, bagOpen, { bagOpen: !bagOpen }],
    ['Quests', <ScrollIcon />, questsOpen, { questsOpen: !questsOpen }],
    ['Skills', <HammerIcon />, skillsOpen, { skillsOpen: !skillsOpen }],
    ['Map', <MapIcon />, mapOpen, { mapOpen: !mapOpen }],
    ['Controls', '?', helpOpen, { helpOpen: !helpOpen }],
  ] as const;
  return (
    <div className="touch-menu">
      {items.map(([name, icon, open, patch]) => (
        <button key={name} aria-label={name} aria-pressed={open} className={open ? 'on' : ''} onClick={() => setUi({ ...shut, ...patch })}>
          {icon}
        </button>
      ))}
    </div>
  );
}
