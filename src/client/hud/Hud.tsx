import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { debugging, config, sendIntent, uiStore, useUi } from '../store';
import { loadProgress } from '../scene/assets';
import { startSound } from '../audio/music';
import { describeSave, play, savedWhen, saveStatus, storedSave } from '../save';
import type { Save } from '../../core/save';
import { fromCode, type CodeProblem } from '../../core/saveCode';
import { comeIn, takeOver, toBeat } from '../opening';
import { overlay } from '../overlay';
import { ActionBar, ActionPrompt, BagPanel, CombatFlash, HeatGlow, Messages, Nameplates, PlayerCastBar, PlayerFrame, TargetFrame, Tooltip, TravelFade, ZoneLabel } from './Frames';
import { Compass } from './Compass';
import { CombatLog } from './CombatLog';
import { QuestBanner, QuestTracker } from './Quests';
import { SkillsPanel, XpBar } from './Skills';
import { CogIcon } from './icons';
import { Menu } from './Menu';
import { StanceBar } from './StanceBar';
import { MoveButtons, Stick, TouchMenu, UseButton } from './Touch';
import { Dialogue } from './Dialogue';
import { HeldStack } from './Slots';
import { Fps } from './Fps';
import { DebugPanel, HelpPanel, HexMap, PanelRange, StructurePanels } from './Panels';

/** Covers the world until the models have downloaded. */
function LoadingOverlay() {
  const { loaded, total, done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  return (
    <div className={`loading ${done ? 'done' : ''}`}>
      <div className="loading-title">Reclaimer</div>
      <div className="loading-sub">Loading…</div>
      <div className="bar loading-bar">
        <div className="bar-fill" style={{ width: `${(total ? loaded / total : 0) * 100}%` }} />
      </div>
    </div>
  );
}

/** How the words before the shop go, in milliseconds: one line after another, all of them for a while, and then away. */
const STORY = { line: 4200, stays: 1200, fades: 900 };

/**
 * What there is before play: the title, and then either on from where you left off, or into the mage's shop, where he
 * takes you on. Until then no key reaches the game.
 */
function Intro() {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  // Browsers only let a page make a sound once it has been pressed, so that comes first, and the music with it.
  const [pressed, setPressed] = useState(false);
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [name, setName] = useState('');
  const [stored] = useState(storedSave);
  const saved = stored && typeof stored === 'object' ? stored : null;
  const [view, setView] = useState<'title' | 'sure' | 'story' | 'new' | 'code'>('title');
  const input = useRef<HTMLInputElement>(null);
  const { before, says, answers, prompt } = config.zone.intro;
  const opening = useUi((u) => u.opening);
  const ready = useUi((u) => u.shopReady);
  const talking = view === 'new';
  /** The words are on their way out. */
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (pressed) return;
    const press = (e: Event) => {
      if (e instanceof KeyboardEvent && ['Escape', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      startSound();
      setPressed(true);
    };
    window.addEventListener('click', press);
    window.addEventListener('keydown', press);
    return () => {
      window.removeEventListener('click', press);
      window.removeEventListener('keydown', press);
    };
  }, [pressed]);
  useEffect(() => {
    if (talking && !leaving) toBeat('enter');
  }, [talking, leaving]);
  useEffect(() => {
    if (talking && ready && !leaving) return comeIn();
  }, [talking, ready, leaving]);
  useEffect(() => {
    if (view !== 'story') return;
    const t = setTimeout(told ? () => setView('new') : () => setTold(true), told ? STORY.fades : STORY.line * before.length + STORY.stays);
    return () => clearTimeout(t);
  }, [view, told]);
  useEffect(() => {
    if (!open || leaving) return;
    if (opening === 'hire') input.current?.focus({ preventScroll: true });
    const swallow = (e: KeyboardEvent) => {
      if (view === 'story' && !e.repeat) setTold(true);
      if (e.target === input.current || (e.target as Element | null)?.closest?.('.intro')) return;
      // The first press has work to do on its way.
      if (pressed) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', swallow, { capture: true });
    return () => window.removeEventListener('keydown', swallow, { capture: true });
  }, [open, leaving, pressed, opening, view]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setOpen(false), 600);
    return () => clearTimeout(t);
  }, [leaving]);
  if (!done || !open) return null;
  if (!pressed)
    return (
      <button className="intro intro-start">
        <span className="intro-name">Reclaimer</span>
        <span className="intro-press">{uiStore.get().touch ? 'Tap to start' : 'Press any key'}</span>
      </button>
    );
  // Another tab may have played on since this one opened.
  const latest = () => {
    const now = storedSave();
    return now && typeof now === 'object' ? now : saved;
  };
  const start = (from: Save | null) => {
    if (leaving) return;
    play(from);
    // Give the keyboard back to the game right away, not after the fade.
    (document.activeElement as HTMLElement | null)?.blur();
    setLeaving(true);
  };
  const begin = () => {
    setTold(false);
    setView('story');
  };
  const sign = (e: FormEvent) => {
    e.preventDefault();
    toBeat('job');
  };
  const leave = () => {
    if (leaving) return;
    sendIntent({ type: 'setName', name });
    start(null);
    takeOver();
  };
  const beat = opening === null || opening === 'through' ? 'gate' : opening;
  const next = { job: () => toBeat('world'), world: () => toBeat('why'), why: () => toBeat('jar'), jar: () => toBeat('axe'), axe: () => toBeat('gate'), gate: () => leave() };
  const hero = (s: Save) => s.hero.name || config.player.name;
  return (
    <div
      className={`intro ${leaving ? 'leaving' : ''} ${talking ? 'talk' : view === 'story' ? `story ${told ? 'told' : ''}` : 'title'} ${ready ? 'ready' : ''}`}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      // No need to wait for the rest of it, or for him to look up.
      onClick={() => {
        if (view === 'story') setTold(true);
        else if (talking && ready && beat === 'enter') toBeat('hire');
      }}
    >
      <div className="intro-card">
        {talking && beat !== 'enter' && (
          <>
            <div className="intro-who">{config.zone.shop.mage.name}</div>
            <p key={beat} className="intro-line">
              “{says[beat].replace('{name}', name.trim() || config.player.name)}”
            </p>
            {beat === 'hire' ? (
              <form className="intro-sign" onSubmit={sign}>
                <div className="intro-sign-row">
                  <input
                    aria-label={prompt}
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
                    {answers.hire}
                  </button>
                </div>
              </form>
            ) : (
              <div key={`${beat} answer`} className={`intro-choices ${beat === 'gate' ? 'waits' : ''}`}>
                <button className="primary" autoFocus onClick={next[beat]}>
                  {answers[beat]}
                </button>
                <button type="button" className="intro-link" onClick={() => leave()}>
                  Skip
                </button>
              </div>
            )}
          </>
        )}
        {view === 'title' && (
          <>
            <div className="intro-name">Reclaimer</div>
            <div className="intro-menu">
              {saved && (
                <button className="primary" autoFocus onClick={() => start(latest())}>
                  Continue
                  <small>
                    {hero(saved)}: {describeSave(saved).toLowerCase()}. Saved {savedWhen(saved)}.
                  </small>
                </button>
              )}
              <button className={saved ? '' : 'primary'} autoFocus={!saved} onClick={() => (saved ? setView('sure') : begin())}>
                New Game
              </button>
              <button onClick={() => setView('code')}>Load a Save Code</button>
            </div>
            {stored === 'newer' && <p className="intro-note">Your save is from a newer version. Reload the page to update. Starting a new game will replace it.</p>}
            {stored === 'outdated' && <p className="intro-note">The game has changed too much to load your old save. You will start a new game.</p>}
            {stored === 'unreadable' && <p className="intro-note">Your old save can’t be read.</p>}
          </>
        )}
        {view === 'story' &&
          before.map((l, i) => (
            <p key={l} className="intro-line" style={{ animationDelay: `${i * STORY.line + 400}ms` }}>
              {l}
            </p>
          ))}
        {view === 'sure' && saved && (
          <>
            <div className="intro-title">New Game</div>
            <p className="intro-note">Starting a new game erases {hero(saved)}’s progress.</p>
            <div className="intro-choices">
              <button className="primary" onClick={begin}>
                Start over
              </button>
              <button autoFocus onClick={() => setView('title')}>
                Go back
              </button>
            </div>
          </>
        )}
        {view === 'code' && <LoadCode replacing={saved} onLoad={start} onBack={() => setView('title')} />}
      </div>
    </div>
  );
}

const CODE_TROUBLE: Record<CodeProblem, string> = {
  'not-a-code': 'That isn’t a save code. One starts with RCL1.',
  damaged: 'Part of that code is missing or changed. Try copying all of it again.',
  unreadable: 'That code can’t be read.',
  outdated: 'That code is from an old version of the game and no longer works.',
  newer: 'That code is from a newer version of the game. Reload the page to get that version.',
};

/** Progress brought from somewhere else. It says what is in the code before anything is replaced. */
function LoadCode({ replacing, onLoad, onBack }: { replacing: Save | null; onLoad: (s: Save) => void; onBack: () => void }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Save | CodeProblem | null>(null);
  useEffect(() => {
    let current = true;
    setFound(null);
    if (text.trim()) void fromCode(text, config).then((f) => current && setFound(f));
    return () => {
      current = false;
    };
  }, [text]);
  const save = found && typeof found === 'object' ? found : null;
  const name = (s: Save) => s.hero.name || config.player.name;
  return (
    <div className="intro-return">
      <p className="intro-note">Copy a save code from the menu <CogIcon /> on your other device, and paste it here.</p>
      <textarea className="intro-code" aria-label="Save code" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      {typeof found === 'string' && <p className="intro-note">{CODE_TROUBLE[found]}</p>}
      {save && (
        <p className="intro-note">
          {name(save)}: {describeSave(save).toLowerCase()}. Saved {savedWhen(save)}.
          {replacing && ` Loading it erases ${name(replacing)}’s progress here.`}
        </p>
      )}
      <div className="intro-choices">
        <button className="primary" disabled={!save} onClick={() => save && onLoad(save)}>
          Load this save
        </button>
        <button onClick={onBack}>Go back</button>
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
  const arriving = useUi((u) => u.arriving || u.opening === 'through');
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlay.layer = layer.current;
    return () => {
      overlay.layer = null;
    };
  }, []);
  return (
    <div className={`hud ${touch ? 'touch' : ''} ${arriving ? 'arriving' : ''}`} onContextMenu={(e) => touch && e.preventDefault()}>
      {touch && <Stick />}
      <div className="vignette" />
      <Fps />
      <HeatGlow />
      <CombatFlash />
      <TravelFade />
      <LoadingOverlay />
      <Intro />
      <SaveTrouble />
      <div className="world-layer" ref={layer}>
        <Nameplates />
        {!touch && <ActionPrompt />}
      </div>
      <div className="frames">
        <div className="frame-column">
          <PlayerFrame />
          {debugging && <DebugPanel />}
          <QuestTracker />
        </div>
        <TargetFrame />
      </div>
      <QuestBanner />
      <Compass />
      <ZoneLabel />
      <Messages />
      <div className="bottom-center">
        <XpBar />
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
      <Dialogue />
      <HeldStack />
      <HexMap />
      <SkillsPanel />
      <HelpPanel />
      <Menu />
      <Tooltip />
      <PanelRange />
    </div>
  );
}
