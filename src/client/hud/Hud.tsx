import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { config } from '../store';
import { loadProgress } from '../scene/assets';
import { overlay } from '../overlay';
import { ActionBar, ActionPrompt, BagPanel, CombatFlash, Messages, Nameplates, PlayerCastBar, PlayerFrame, TargetFrame, Tooltip, ZoneLabel } from './Frames';
import { CombatLog } from './CombatLog';
import { DebugPanel, HelpPanel, HexMap, PanelRange, StructurePanels } from './Panels';

/** Covers the world until the KayKit models have downloaded. */
function LoadingOverlay() {
  const { loaded, total, done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  return (
    <div className={`loading ${done ? 'done' : ''}`}>
      <div className="loading-title">Reclaimer</div>
      <div className="loading-sub">Approaching the Reach…</div>
      <div className="bar loading-bar">
        <div className="bar-fill" style={{ width: `${(total ? loaded / total : 0) * 100}%` }} />
      </div>
    </div>
  );
}

/**
 * Scene-setting card shown once the models have loaded. It swallows the click
 * or key that dismisses it, so that input never reaches the game.
 */
function Intro() {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const intro = config.zone.intro;
  useEffect(() => {
    if (!done || !open) return;
    const dismiss = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.repeat || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key))) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      window.removeEventListener('keydown', dismiss, { capture: true });
      setLeaving(true);
      setTimeout(() => setOpen(false), 600);
    };
    // Give the fade-in a moment so a key held through loading doesn't skip it.
    const t = setTimeout(() => {
      window.addEventListener('keydown', dismiss, { capture: true });
    }, 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', dismiss, { capture: true });
    };
  }, [done, open]);
  if (!done || !open) return null;
  return (
    <div
      className={`intro ${leaving ? 'leaving' : ''}`}
      onPointerDown={(e) => {
        e.stopPropagation();
        setLeaving(true);
        setTimeout(() => setOpen(false), 600);
      }}
    >
      <div className="intro-card">
        <div className="intro-title">{intro.title}</div>
        {intro.paragraphs.map((p, i) => (
          <p key={i} className="intro-line" style={{ animationDelay: `${0.5 + i * 0.9}s` }}>
            {p}
          </p>
        ))}
        <div className="intro-prompt" style={{ animationDelay: `${0.5 + intro.paragraphs.length * 0.9 + 0.3}s` }}>
          {intro.prompt}
        </div>
      </div>
    </div>
  );
}

/** HTML HUD over the canvas. It reads state and sends intents; it never changes game state. */
export function Hud() {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlay.layer = layer.current;
    return () => {
      overlay.layer = null;
    };
  }, []);
  return (
    <div className="hud">
      <CombatFlash />
      <LoadingOverlay />
      <Intro />
      <div className="world-layer" ref={layer}>
        <Nameplates />
        <ActionPrompt />
      </div>
      <div className="frames">
        <div className="frame-column">
          <PlayerFrame />
          <DebugPanel />
        </div>
        <TargetFrame />
      </div>
      <ZoneLabel />
      <Messages />
      <div className="bottom-center">
        <PlayerCastBar />
        <ActionBar />
      </div>
      <CombatLog />
      <BagPanel />
      <StructurePanels />
      <HexMap />
      <HelpPanel />
      <Tooltip />
      <PanelRange />
    </div>
  );
}
