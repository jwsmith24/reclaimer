import type { MouseEvent, PointerEvent } from 'react';
import { controller } from '../controller';
import { gameStore, localPlayer, sendIntent, setUi, uiStore, useGame, useUi } from '../store';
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

/** How to get about, until you have. */
export function TouchHint() {
  const steered = useUi((u) => u.steered);
  return steered ? null : <div className="touch-hint">Tap to go somewhere, or hold and drag to run. Two fingers look around.</div>;
}

/** What E does, as a button under the thumb. */
export function UseButton() {
  useFrameNow(true);
  const prompt = promptFor(gameStore.get()!);
  if (!prompt) return null;
  return (
    <button className={`use-button ${prompt.locked ? 'locked' : ''}`} {...press(() => sendIntent({ type: 'interact' }))}>
      <span>{prompt.locked ? '🔒' : prompt.icon}</span> {prompt.verb}
    </button>
  );
}

/** Sprint and next target, which are a double-tap and Tab on a keyboard. */
export function MoveButtons() {
  const sprinting = useGame((s) => localPlayer(s)!.sprinting);
  return (
    <div className="stance-bar">
      <button className={`stance ${sprinting ? 'on' : ''}`} aria-pressed={sprinting} {...press(() => controller.toggleSprint())}>
        <span className="stance-icon">💨</span>
        <span className="stance-name">Sprint</span>
      </button>
      <button className="stance" {...press(() => sendIntent({ type: 'tabTarget' }))}>
        <span className="stance-icon">🎯</span>
        <span className="stance-name">Target</span>
      </button>
    </div>
  );
}

/** The panels that have keys on a keyboard. */
export function TouchMenu() {
  const { bagOpen, questsOpen, mapOpen, helpOpen } = useUi((u) => u);
  const shut = { bagOpen: false, questsOpen: false, mapOpen: false, helpOpen: false, panel: null };
  const items = [
    ['Bag', '🎒', bagOpen, { bagOpen: !bagOpen }],
    ['Quests', '📜', questsOpen, { questsOpen: !questsOpen }],
    ['Map', '🗺', mapOpen, { mapOpen: !mapOpen }],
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
