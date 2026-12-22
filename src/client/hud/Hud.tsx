import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { config, sendIntent, useUi } from '../store';
import { loadProgress } from '../scene/assets';
import { startSound } from '../audio/music';
import { describeSave, play, savedWhen, saveStatus, storedSave } from '../save';
import type { Save } from '../../core/save';
import { overlay } from '../overlay';
import { ActionBar, ActionPrompt, BagPanel, BuildBars, CombatFlash, Messages, Nameplates, PlayerCastBar, PlayerFrame, TargetFrame, Tooltip, TravelFade, ZoneLabel } from './Frames';
import { Compass } from './Compass';
import { CombatLog } from './CombatLog';
import { QuestLog, QuestTracker } from './Quests';
import { SoundControls } from './SoundControls';
import { StanceBar } from './StanceBar';
import { MoveButtons, Stick, TouchMenu, UseButton } from './Touch';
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
 * charter with a name to begin, or goes on from where they left off; until then
 * no key reaches the game.
 */
function Intro() {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [name, setName] = useState('');
  const [stored] = useState(storedSave);
  const saved = stored && typeof stored === 'object' ? stored : null;
  const [anew, setAnew] = useState(!saved);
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
  }, [done, open, leaving, anew]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setOpen(false), 600);
    return () => clearTimeout(t);
  }, [leaving]);
  if (!done || !open) return null;
  // Another tab may have played on since this one opened.
  const latest = () => {
    const now = storedSave();
    return now && typeof now === 'object' ? now : saved;
  };
  const start = (from: Save | null) => {
    if (leaving) return;
    // Browsers only let a page make a sound once it has been pressed.
    startSound();
    play(from);
    // Give the keyboard back to the game right away, not after the fade.
    (document.activeElement as HTMLElement | null)?.blur();
    setLeaving(true);
  };
  const sign = (e: FormEvent) => {
    e.preventDefault();
    if (leaving) return;
    sendIntent({ type: 'setName', name });
    start(null);
  };
  return (
    <div
      className={`intro ${leaving ? 'leaving' : ''}`}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="intro-card">
        <div className="intro-title">{intro.title}</div>
        {anew ? (
          <>
            {intro.paragraphs.map((p, i) => (
              <p key={i} className="intro-line" style={{ animationDelay: `${0.5 + i * 0.9}s` }}>
                {p}
              </p>
            ))}
            <form className="intro-sign" onSubmit={sign}>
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
            {saved && (
              <p className="intro-note">
                Beginning again erases {saved.hero.name || config.player.name}’s progress.{' '}
                <button type="button" className="intro-link" onClick={() => setAnew(false)}>
                  Go back
                </button>
              </p>
            )}
            {stored === 'newer' && <p className="intro-note">There is progress here from a newer version of the game. Reload the page to get that version. If you begin now, this version can’t bring it back.</p>}
            {stored === 'unreadable' && <p className="intro-note">There is progress here that can’t be read.</p>}
          </>
        ) : (
          saved && <Return save={saved} onContinue={() => start(latest())} onNew={() => setAnew(true)} />
        )}
      </div>
    </div>
  );
}

/** For someone who has been here before. */
function Return({ save, onContinue, onNew }: { save: Save; onContinue: () => void; onNew: () => void }) {
  return (
    <div className="intro-return">
      <p className="intro-line">Welcome back, {save.hero.name || config.player.name}.</p>
      <p className="intro-note">
        {describeSave(save)}. Saved {savedWhen(save)}.
      </p>
      <div className="intro-choices">
        <button className="primary" autoFocus onClick={onContinue}>
          Continue
        </button>
        <button onClick={onNew}>New game</button>
      </div>
    </div>
  );
}

/** Says so when progress is no longer being kept here. */
function SaveTrouble() {
  const status = useSyncExternalStore(saveStatus.subscribe, saveStatus.get);
  if (status === 'failed') return <div className="save-trouble">This browser isn’t storing your progress. It will be lost when you close the page.</div>;
  if (status !== 'elsewhere') return null;
  return (
    <div className="intro">
      <div className="intro-card">
        <div className="intro-title">Playing elsewhere</div>
        <p className="intro-note">The game is open in another tab, and your progress is being kept there. This tab has stopped saving.</p>
        <div className="intro-choices">
          <button className="primary" onClick={() => location.reload()}>
            Play here instead
          </button>
        </div>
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
      {touch && <Stick />}
      <div className="vignette" />
      <CombatFlash />
      <TravelFade />
      <LoadingOverlay />
      <Intro />
      <SaveTrouble />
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
