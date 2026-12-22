import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { config, sendIntent, useUi } from '../store';
import { loadProgress } from '../scene/assets';
import { startSound } from '../audio/music';
import { overlay } from '../overlay';
import { ActionBar, ActionPrompt, BagPanel, BuildBars, CombatFlash, Messages, Nameplates, PlayerCastBar, PlayerFrame, TargetFrame, Tooltip, TravelFade, ZoneLabel } from './Frames';
import { Compass } from './Compass';
import { CombatLog } from './CombatLog';
import { QuestLog, QuestTracker } from './Quests';
import { SoundControls } from './SoundControls';
import { StanceBar } from './StanceBar';
import { MoveButtons, TouchHint, TouchMenu, UseButton } from './Touch';
import { DebugPanel, HelpPanel, HexMap, PanelRange, StructurePanels } from './Panels';

/** Covers the world until the models have downloaded. */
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
 * Scene-setting card shown once the models have loaded. The player signs the
 * charter with a name to begin; until then no key reaches the game.
 */
function Intro() {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [name, setName] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const intro = config.zone.intro;
  useEffect(() => {
    if (!done || !open || leaving) return;
    input.current?.focus();
    const swallow = (e: KeyboardEvent) => {
      if (e.target === input.current || (e.target as Element | null)?.closest?.('.intro')) return;
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', swallow, { capture: true });
    return () => window.removeEventListener('keydown', swallow, { capture: true });
  }, [done, open, leaving]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setOpen(false), 600);
    return () => clearTimeout(t);
  }, [leaving]);
  if (!done || !open) return null;
  const begin = (e: FormEvent) => {
    e.preventDefault();
    if (leaving) return;
    startSound();
    sendIntent({ type: 'setName', name });
    // Give the keyboard back to the game right away, not after the fade.
    (document.activeElement as HTMLElement | null)?.blur();
    setLeaving(true);
  };
  return (
    <div
      className={`intro ${leaving ? 'leaving' : ''}`}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="intro-card">
        <div className="intro-title">{intro.title}</div>
        {intro.paragraphs.map((p, i) => (
          <p key={i} className="intro-line" style={{ animationDelay: `${0.5 + i * 0.9}s` }}>
            {p}
          </p>
        ))}
        <form className="intro-sign" onSubmit={begin}>
          <label htmlFor="player-name">{intro.prompt}</label>
          <div className="intro-sign-row">
            <input
              id="player-name"
              ref={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={config.player.nameMaxLength}
              placeholder={config.player.name}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="primary">
              Begin
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** HTML HUD over the canvas. It reads state and sends intents; it never changes game state. */
export function Hud() {
  const touch = useUi((u) => u.touch);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlay.layer = layer.current;
    return () => {
      overlay.layer = null;
    };
  }, []);
  return (
    <div className={`hud ${touch ? 'touch' : ''}`} onContextMenu={(e) => touch && e.preventDefault()}>
      {touch && <TouchHint />}
      <div className="vignette" />
      <CombatFlash />
      <TravelFade />
      <LoadingOverlay />
      <Intro />
      <div className="world-layer" ref={layer}>
        <Nameplates />
        <BuildBars />
        {!touch && <ActionPrompt />}
      </div>
      <div className="frames">
        <div className="frame-column">
          <PlayerFrame />
          <DebugPanel />
          <QuestTracker />
        </div>
        <TargetFrame />
      </div>
      <Compass />
      <ZoneLabel />
      <Messages />
      <div className="bottom-center">
        <PlayerCastBar />
        {!touch && <ActionBar />}
      </div>
      {touch ? (
        <>
          <div className="thumb-pad">
            <UseButton />
            <div className="thumb-row">
              <MoveButtons />
              <StanceBar />
            </div>
            <ActionBar />
          </div>
          <TouchMenu />
        </>
      ) : (
        <>
          <CombatLog />
          <StanceBar />
        </>
      )}
      <BagPanel />
      <StructurePanels />
      <HexMap />
      <QuestLog />
      <HelpPanel />
      <SoundControls />
      <Tooltip />
      <PanelRange />
    </div>
  );
}
