import { useEffect, useState, type ReactNode } from 'react';
import type { WareConfig } from '../../core/config';
import type { BagSlot, DebugAction, DebugKey, Material, IngotId, PlayerEntity, ShopId, StackPlace, Vec2, Wares } from '../../core/types';
import { INGOTS, isFood, isGear, isMaterial, isStored, isSupply, isStory, isUpgrade, STORED } from '../../core/types';
import { canWork, madeAtOnce } from '../../core/skills';
import { holds, salvageOf, chestInReach, stockOf } from '../../core/interact';
import { dist } from '../../core/world';
import { charted, FINDS, goalOf, isExplored, PLACES, useLostPacks, whereabouts } from '../chart';
import { config, gameStore, localPlayer, sendDebug, sendIntent, setUi, uiStore, useGame, useUi, world } from '../store';
import { controller } from '../controller';
import { LockIcon } from './icons';
import { amountOf, slotProps, type Amount } from './Slots';
import { foodStat, supplyStat, gearStat, MAT_ICON, MAT_NAME, shortTime, upgradeStat, useFrameNow, partsOf } from './Frames';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`modal ${wide ? 'wide' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
      <div className="modal-head">
        <span>{title}</span>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </div>
  );
}

const close = () => setUi({ panel: null });

/** Closes a structure panel when the player walks away from it. */
export function PanelRange() {
  useEffect(() => {
    const t = setInterval(() => {
      const ui = uiStore.get();
      const s = gameStore.get();
      const p = localPlayer(s);
      if (!ui.panel || !s || !p) return;
      const st = s.entities[ui.panel.structureId];
      // The flask comes along.
      // Nobody goes on talking to somebody who walks away.
      if (ui.panel.structureId !== 'flask' && (!st || dist(st.pos, p.pos) > (ui.panel.kind === 'talk' ? 4.5 : 9))) setUi({ panel: null });
    }, 250);
    return () => clearInterval(t);
  }, []);
  return null;
}

/** What it takes, counting what is in the bag as well as in the chest. */
function Cost({ cost }: { cost: Partial<Record<Material, number>> }) {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  return (
    <span className="cost">
      {Object.entries(cost).map(([m, need]) => {
        const have = stockOf(s, p, m as Material);
        return (
          <span key={m} className={have >= need ? 'ok' : 'short'}>
            {MAT_ICON[m as Material]} {need} {MAT_NAME[m as Material]} <span className="dim">(have {have})</span>
          </span>
        );
      })}
    </span>
  );
}

// --------------------------------------------------------------------------

/** Whatever is in the bag that can be broken down here. Each needs a second click, since there is no undo. */
function SalvageList({ shop }: { shop: ShopId }) {
  const bag = useGame((s) => localPlayer(s)!.bag);
  const [arming, setArming] = useState<string | null>(null);
  /** A button that has to be pressed twice. */
  const twice = (key: string, does: string, act: () => void) => (
    <button
      className={arming === key ? 'armed' : ''}
      onBlur={() => setArming(null)}
      // Lifting a finger counts as leaving, which would undo every first tap.
      onPointerLeave={(e) => e.pointerType !== 'touch' && setArming(null)}
      onClick={() => {
        if (arming === key) act();
        setArming(arming === key ? null : key);
      }}
    >
      {arming === key ? 'Confirm' : does}
    </button>
  );
  const goods = bag.flatMap((s, bagIndex) => {
    const parts = s && salvageOf(s.item, config);
    return parts?.at === shop ? [{ item: s!.item, count: s!.count, bagIndex, into: partsOf(parts.into, s!.count) }] : [];
  });
  if (!goods.length) return null;
  return (
    <div className="salvage-list">
      <div className="wo-title">Break down</div>
      {goods.map(({ item, count, bagIndex, into }) => {
        const key = `${bagIndex}-${item}`;
        return (
          <div key={key} className="stash-row">
            <span className="stash-icon">{MAT_ICON[item]}</span>
            <span className="stash-name">
              {MAT_NAME[item]}
              {count > 1 && ` ×${count}`}
            </span>
            <span className="hint salvage-parts">{into}</span>
            <span className="stash-actions">{twice(key, 'Break down', () => sendIntent({ type: 'salvage', shop, bagIndex, item }))}</span>
          </div>
        );
      })}
      <p className="hint">The materials go in your chest.</p>
    </div>
  );
}

const AMOUNTS: { amount: Amount; label: string }[] = [
  { amount: 'stack', label: 'Stack' },
  { amount: 'half', label: 'Half' },
  { amount: 'one', label: 'One' },
];

/** What is stored over what is carried. A tap sends some of a stack across, and dragging puts it where you want it. */
function StashPanel() {
  const stash = useGame((s) => s.stash);
  const bag = useGame((s) => localPlayer(s)!.bag);
  const touch = useUi((u) => u.touch);
  const [amount, setAmount] = useState<Amount>('stack');
  const carrying = bag.reduce((n, s) => n + (s && isMaterial(s.item) ? s.count : 0), 0);
  const across = (from: StackPlace, stack: BagSlot, some: Amount) => {
    const count = amountOf(stack, some);
    if (typeof from === 'string') sendIntent({ type: 'withdraw', item: from, count });
    else if (isStored(stack.item)) sendIntent({ type: 'moveStack', from, to: stack.item, count });
  };
  return (
    <Modal title="Your Chest" onClose={close}>
      <p className="flavor">What you store here is safe when you die. Crafting and building can use it too.</p>
      <div className="chest">
        {STORED.map((m) => {
          const stack = stash[m] ? { item: m, count: stash[m] } : null;
          return (
            <div key={m} className="chest-cell">
              <button
                className={`bag-slot ${stack ? 'gear' : 'empty'}`}
                aria-label={`${MAT_NAME[m]} in the chest`}
                {...slotProps(m, stack, { amount, onRightClick: () => stack && across(m, stack, 'half') })}
                onClick={() => stack && across(m, stack, amount)}
              >
                <span className={stack ? 'slot-icon' : 'slot-ghost'}>{MAT_ICON[m]}</span>
                {stack && <span className="slot-count">{stack.count}</span>}
              </button>
              <span className="equip-label">{MAT_NAME[m]}</span>
            </div>
          );
        })}
      </div>
      <div className="chest-bar">
        <span className="wo-title">Your bag</span>
        <span className="amounts" role="group" aria-label="How much to move">
          {AMOUNTS.map((a) => (
            <button key={a.amount} className={a.amount === amount ? 'on' : ''} aria-pressed={a.amount === amount} onClick={() => setAmount(a.amount)}>
              {a.label}
            </button>
          ))}
        </span>
      </div>
      <div className="chest">
        {bag.map((s, i) => (
          <button
            key={i}
            className={`bag-slot ${s ? 'gear' : 'empty'}`}
            aria-label={s ? `${MAT_NAME[s.item]} in the bag` : 'Empty'}
            {...slotProps(i, s, { amount, onRightClick: () => s && across(i, s, 'half') })}
            onClick={() => s && across(i, s, amount)}
          >
            {s && <span className="slot-icon">{MAT_ICON[s.item]}</span>}
            {s && s.count > 1 && <span className="slot-count">{s.count}</span>}
          </button>
        ))}
      </div>
      <button className="primary" disabled={!carrying} onClick={() => sendIntent({ type: 'deposit' })}>
        Store all materials ({carrying})
      </button>
      <p className="hint">{touch ? 'Tap a stack to move it, or drag it.' : 'Click a stack to move it. Right-click moves half.'}</p>
    </Modal>
  );
}

const statOf = (g: Wares, p: PlayerEntity) => (isUpgrade(g) ? upgradeStat(g) : isGear(g) ? gearStat(g) : isFood(g) ? foodStat(g) : isSupply(g) ? supplyStat(g, p) : g === 'lanternFrame' ? 'For the mage to put his lens in' : g === 'woodenHandle' ? 'For blades, axes and pickaxes' : g === 'heartwoodHandle' ? 'For the best blades and axes' : null);

/** What can be made here, one thing at a time, and what can be broken down. */
function ShopPanel({ id }: { id: ShopId }) {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const shop = config.shops[id];
  const makes = shop.makes.filter((w) => holds(w.when, s));
  const { name: skillName } = config.skills.skills[shop.skill];
  const chest = chestInReach(p, id, world);
  /** Worn or carried. What is lost with a pack loses its tick, since it wants making again. */
  const has = (g: Wares) => (isUpgrade(g) ? p.upgrades.includes(g) : isGear(g) ? Object.values(p.equipment).includes(g) || p.bag.some((x) => x?.item === g) : isStory(g) && p.bag.some((x) => x?.item === g));
  const stateOf = (w: WareConfig) => {
    // Upgrades are one of a kind.
    if ((isUpgrade(w.output) || isStory(w.output)) && has(w.output)) return 'owned';
    if ((w.tier ?? 1) > s.forgeTier || !canWork(p, shop, w, config)) return 'locked';
    return Object.entries(w.input).every(([m, n]) => stockOf(s, p, m as Material, chest) >= n) ? 'ready' : 'short';
  };
  // Opens on the best of what can be made now.
  const [chosen, choose] = useState(() => ([...makes].reverse().find((w) => stateOf(w) === 'ready') ?? makes.find((w) => stateOf(w) === 'short') ?? makes[0]).output);
  const w = makes.find((x) => x.output === chosen)!;
  const state = stateOf(w);
  const count = madeAtOnce(p, shop.skill, w, config);
  const first = !p.made.includes(chosen);
  const verb = id === 'flask' ? 'Brew' : 'Make';
  return (
    <Modal title={shop.name} onClose={close} wide>
      {id === 'flask' && <p className="flavor">{chest ? 'It sloshes hopefully.' : 'It sloshes hopefully. Out here it can only drink what is in your bag.'}</p>}
      <div className="wares">
        {makes.map((x) => {
          const is = stateOf(x);
          return (
            <button key={x.output} className={`ware ${is} ${x.output === chosen ? 'on' : ''}`} aria-pressed={x.output === chosen} onClick={() => choose(x.output)}>
              <span className="ware-icon">{MAT_ICON[x.output]}</span>
              <span className="ware-name">{MAT_NAME[x.output]}</span>
              {is === 'locked' && (
                <span className="ware-note">
                  <LockIcon /> {x.tier ?? x.level}
                </span>
              )}
              {is !== 'locked' && has(x.output) && (
                <span className="ware-note" aria-label="You have this">
                  ✓
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="ware-shown">
        <div className="ware-head">
          <span className="ware-icon">{MAT_ICON[chosen]}</span>
          <div>
            <div className="ware-title">
              {MAT_NAME[chosen]}
              {count > 1 && ` ×${count}`}
            </div>
            <div className="ware-stat">{statOf(chosen, p)}</div>
          </div>
        </div>
        <ul className="ware-cost">
          {(Object.entries(w.input) as [Material, number][]).map(([m, need]) => {
            const have = stockOf(s, p, m, chest);
            return (
              <li key={m} className={have >= need ? 'ok' : 'short'}>
                <span className="ware-icon">{MAT_ICON[m]}</span>
                <span>
                  {need} {MAT_NAME[m]}
                </span>
                <span className="dim">you have {have}</span>
              </li>
            );
          })}
        </ul>
        <div className="ware-foot">
          <span className={first ? 'ware-xp first' : 'ware-xp'}>
            +{w.xp * (first ? config.skills.firstTimeMultiplier : 1)} {skillName} XP{first && ', first time bonus'}
          </span>
          <button
            className="primary"
            disabled={state !== 'ready'}
            aria-label={`${verb} ${MAT_NAME[chosen]}`}
            onClick={() => {
              // Out of the way, to see it made.
              const start = () => sendIntent({ type: 'order', shop: id, output: chosen });
              const at = config.zone.structures.find((x) => x.id === id)?.work?.stand;
              if (at) controller.goTo({ at, then: start });
              else start();
              close();
            }}
          >
            {state === 'owned' ? 'Owned' : state === 'locked' ? (w.tier ? `Needs tier ${w.tier}` : `Requires ${skillName} ${w.level}`) : state === 'short' ? 'Need more materials' : has(chosen) ? `${verb} another` : verb}
          </button>
        </div>
      </div>
      {shop.tiers && <TierUpgrade shop={id} />}
      <SalvageList shop={id} />
    </Modal>
  );
}

/** What the next tier takes, and what it brings. */
function TierUpgrade({ shop: id }: { shop: ShopId }) {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const shop = config.shops[id];
  const cost = shop.tiers![s.forgeTier];
  if (!cost) return null;
  const tier = s.forgeTier + 1;
  const brings = shop.makes.filter((w) => w.tier === tier && holds(w.when, s)).map((w) => MAT_NAME[w.output]);
  const short = Object.entries(cost).some(([m, n]) => stockOf(s, p, m as Material) < n);
  return (
    <div className="tier-up">
      <div className="wo-title">Upgrade to tier {tier}</div>
      <p className="hint">{brings.join(', ')}</p>
      <div className="row">
        <Cost cost={cost} />
        <button disabled={short} onClick={() => sendIntent({ type: 'upgrade' })}>
          Upgrade
        </button>
      </div>
    </div>
  );
}

/** Ore goes in, and ingots come out a while later. */
function SmelterPanel() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const shop = config.shops.smelter;
  const { queue, ready } = s.smelter;
  const waiting = INGOTS.reduce((n, i) => n + queue[i], 0);
  const done = INGOTS.filter((i) => ready[i]);
  const left = waiting ? Math.max(0, Math.ceil((s.smelter.nextAt - Date.now()) / 1000 + (waiting - 1) * shop.seconds!)) : 0;
  return (
    <Modal title={shop.name} onClose={close}>
      <p className="flavor">{waiting ? `${waiting} ${waiting > 1 ? 'ingots' : 'ingot'} to go, ${shortTime(left * 1000)} left.` : 'It is warm, and would like some ore.'}</p>
      {shop.makes.map((w) => {
        const [[m, each]] = Object.entries(w.input) as [Material, number][];
        const most = Math.floor(stockOf(s, p, m) / each);
        const output = w.output as IngotId;
        const smelt = (count: number) => sendIntent({ type: 'smelt', output, count });
        return (
          <div key={output} className="stash-row">
            <span className="stash-icon">{MAT_ICON[output]}</span>
            <span className="stash-name">
              {MAT_NAME[output]}
              <span className="hint salvage-parts">
                {each} {MAT_NAME[m]} each, you have {stockOf(s, p, m)}
              </span>
            </span>
            <span className="stash-actions">
              <button disabled={!most} aria-label={`Smelt one ${MAT_NAME[output]}`} onClick={() => smelt(1)}>
                One
              </button>
              <button disabled={!most} aria-label={`Smelt every ${MAT_NAME[output]}`} onClick={() => smelt(most)}>
                All{most > 1 && ` ${most}`}
              </button>
            </span>
          </div>
        );
      })}
      <button className="primary" disabled={!done.length} onClick={() => sendIntent({ type: 'collect' })}>
        {done.length ? `Collect ${done.map((i) => `${ready[i]} ${MAT_NAME[i]}`).join(', ')}` : 'Nothing to collect yet'}
      </button>
      <SalvageList shop="smelter" />
      <p className="hint">It works while you are out. What you collect goes in your chest.</p>
    </Modal>
  );
}

/** What is on the map so far, and what is not. */
function MapTablePanel() {
  const map = useGame((s) => s.map);
  const known = PLACES.filter((p) => isExplored(map, p.x, p.z));
  const packs = useLostPacks();
  return (
    <Modal title="Map Table" onClose={close}>
      <div className="survey">
        <div className="bar wo">
          <div className="bar-fill" style={{ width: `${charted(map) * 100}%` }} />
          <div className="bar-text">{Math.floor(charted(map) * 100)}% of the Thornwood explored</div>
        </div>
        <div className="wo-title">
          Places{' '}
          <span className="dim">
            {known.length} of {PLACES.length}
          </span>
        </div>
        <p>{known.map((p) => p.name.replace(/^the /, '')).join(' · ')}</p>
        {packs.map((b) => (
          <p key={b.id} className="lost">
            Your lost pack is {whereabouts(b.pos)}.
          </p>
        ))}
        <button className="primary" onClick={() => setUi({ panel: null, mapOpen: true })}>
          Open the map
        </button>
      </div>
    </Modal>
  );
}

type LootRow = { item: Material; count: number; sourceIds: string[] };

/**
 * Loot window: one corpse, or every nearby corpse after a shift-click / Shift+E.
 * Like items from several corpses merge into one row; taking it pulls from each.
 */
function LootPanel({ sourceIds }: { sourceIds: string[] }) {
  // Joined string so the selector result compares by value.
  const joined = useGame((s) => {
    const out: string[] = [];
    for (const id of sourceIds) {
      const e = s.entities[id];
      if (e?.type !== 'enemy' || e.state !== 'dead' || e.lootOwnerId !== s.playerId) continue;
      for (const l of e.loot) out.push(`${id}|${l.item}|${l.count}`);
    }
    return out.join(';');
  });
  const rows: LootRow[] = [];
  for (const r of joined ? joined.split(';') : []) {
    const [sourceId, item, count] = r.split('|');
    let row = rows.find((x) => x.item === item);
    if (!row) rows.push((row = { item: item as Material, count: 0, sourceIds: [] }));
    row.count += Number(count);
    row.sourceIds.push(sourceId);
  }
  const corpses = new Set(rows.flatMap((r) => r.sourceIds)).size;
  const name = useGame((s) => s.entities[sourceIds[0]]?.name ?? 'Corpse');
  const empty = rows.length === 0;
  useEffect(() => {
    if (empty) close();
  }, [empty]);
  if (empty) return null;
  const take = (r: LootRow) => r.sourceIds.forEach((sourceId) => sendIntent({ type: 'takeLoot', sourceId, item: r.item }));
  return (
    <Modal title={corpses > 1 ? `Loot: ${corpses} corpses` : `Loot: ${name}`} onClose={close}>
      <div className="loot-list">
        {rows.map((r) => (
          <button key={r.item} className="loot-row" onClick={() => take(r)}>
            <span className="loot-icon">{MAT_ICON[r.item]}</span>
            <span className="loot-name">{MAT_NAME[r.item]}</span>
            <span className="loot-count">×{r.count}</span>
          </button>
        ))}
      </div>
      <div className="loot-actions">
        <span className="hint">Click an item to take it. Shift-click a corpse to take everything.</span>
        <button onClick={() => rows.forEach(take)}>Take all</button>
      </div>
    </Modal>
  );
}

function CampfirePanel() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  return (
    <Modal title="Hearth" onClose={close}>
      <p className="flavor">You heal while you are in the shop.</p>
      {config.items.campfireRecipes.map((r) => {
        const short = (Object.entries(r.cost) as [Material, number][]).find(([m, n]) => stockOf(s, p, m) < n)?.[0];
        return (
          <div key={r.output} className="craft-row">
            <span className="loot-icon">{MAT_ICON[r.output]}</span>
            <div className="craft-info">
              <div className="loot-name">
                {MAT_NAME[r.output]}
                {r.count > 1 && ` ×${r.count}`}
              </div>
              <div className="hint">
                {isGear(r.output) && <>{gearStat(r.output)} · </>}
                {isFood(r.output) && <div>{foodStat(r.output)}</div>}
                <Cost cost={r.cost} />
              </div>
            </div>
            <span data-tip={short && `Not enough ${MAT_NAME[short].toLowerCase()}`}>
              <button className="primary" disabled={!!short} onClick={() => sendIntent({ type: 'craft', item: r.output })}>
                {r.verb}
              </button>
            </span>
          </div>
        );
      })}
      <p className="hint">Uses materials from your bag and your chest.</p>
    </Modal>
  );
}

/** Something in the camp to be built. */
function SitePanel({ id }: { id: string }) {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const { name, build } = config.zone.structures.find((x) => x.id === id)!;
  const { cost, does } = build!;
  const short = Object.entries(cost).some(([m, n]) => stockOf(s, p, m as Material) < n);
  return (
    <Modal title={name} onClose={close}>
      <p className="flavor">{does}</p>
      <div className="row">
        <Cost cost={cost} />
      </div>
      <button
        className="primary"
        disabled={short}
        onClick={() => {
          sendIntent({ type: 'build', structureId: id });
          close();
        }}
      >
        Build
      </button>
    </Modal>
  );
}

/** Where the gate goes, once there is more than one place. */
function GatePanel() {
  const { name, volcano } = config.zone;
  const places = [
    { to: 'thornwood', name: `The ${name}`, says: 'Wood, herbs, ore, and everything that lives among them.' },
    { to: 'volcano', name: volcano.title, says: 'Ember, down in the crater. Stay out of the heat.' },
  ] as const;
  return (
    <Modal title={config.zone.gate.name} onClose={close}>
      <p className="flavor">“Where to?”</p>
      {places.map((x, i) => (
        <section key={x.to} className="order-line">
          <div className="order-says">
            <div className="ware-title">{x.name}</div>
            <div className="hint">{x.says}</div>
          </div>
          <button
            className="primary"
            autoFocus={!i}
            aria-label={`Go to ${x.name}`}
            onClick={() => {
              sendIntent({ type: 'travel', to: x.to });
              close();
            }}
          >
            Go
          </button>
        </section>
      ))}
    </Modal>
  );
}

/** What the mage has asked for, and what he has had so far. */
function OrderPanel() {
  const s = useGame((x) => x);
  const { lines, thanks } = config.zone.order;
  const done = lines.every((l) => (s.sent[l.material] ?? 0) >= l.count);
  return (
    <Modal title={config.zone.shop.mage.name} onClose={close}>
      <p className="clue-text">{done ? thanks : '“Give me what you have now, and the rest when you find it.”'}</p>
      {lines.map(({ material, count, where, reward }) => {
        const sent = s.sent[material] ?? 0;
        const all = Math.min(stockOf(s, localPlayer(s)!, material), count - sent);
        const send = (n: number) => sendIntent({ type: 'send', material, count: n });
        return (
          <section key={material} className={`order-line ${sent >= count ? 'done' : ''}`}>
            <span className="ware-icon">{MAT_ICON[material]}</span>
            <div className="order-says">
              <div className="ware-title">{MAT_NAME[material]}</div>
              {sent < count && <div className="hint">{where}</div>}
              <div className="hint first">
                {sent < count ? 'Reward' : 'You got'}: {reward}
              </div>
              <div className="bar wo">
                <div className="bar-fill" style={{ width: `${(sent / count) * 100}%` }} />
                <div className="bar-text">
                  {sent} of {count}
                </div>
              </div>
              {sent < count && (
                <div className="buttons row">
                  <button className="primary" disabled={!all} aria-label={all ? `Give ${all > 1 ? 'all ' : ''}${all} ${MAT_NAME[material]}` : undefined} onClick={() => send(all)}>
                    {all > 1 ? `Give all ${all}` : all ? 'Give 1' : 'None to give'}
                  </button>
                  {all > 1 && <button onClick={() => send(1)}>Give one</button>}
                </div>
              )}
            </div>
          </section>
        );
      })}
      {!done && <p className="hint">Includes what is in your chest. Keep some if you want to make better tools.</p>}
    </Modal>
  );
}

export function StructurePanels() {
  const panel = useUi((u) => u.panel);
  if (!panel) return null;
  if (panel.kind === 'loot') return <LootPanel sourceIds={panel.sourceIds ?? [panel.structureId]} />;
  if (panel.kind === 'stash') return <StashPanel />;
  if (panel.kind === 'campfire') return <CampfirePanel />;
  if (panel.kind === 'site') return <SitePanel id={panel.structureId} />;
  if (panel.kind === 'order') return <OrderPanel />;
  if (panel.kind === 'gate') return <GatePanel />;
  if (panel.kind === 'map') return <MapTablePanel />;
  if (panel.kind === 'shop' && panel.structureId === 'smelter') return <SmelterPanel />;
  if (panel.kind === 'shop') return <ShopPanel key={panel.structureId} id={panel.structureId as ShopId} />;
  return null;
}

// --------------------------------------------------------------------------
// Hex map: three overworld hexes; the forest hex shows explored cells.

const HEX = 120;
const S3 = Math.sqrt(3);
const hexCenter = (q: number, r: number) => ({ x: HEX * 1.5 * q, y: HEX * S3 * (r + q / 2) });
const hexPoints = (cx: number, cy: number, size = HEX) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return `${(cx + size * Math.cos(a)).toFixed(1)},${(cy + size * Math.sin(a)).toFixed(1)}`;
  }).join(' ');

/** Where you fell: a cross, over a dark one so that it shows on anything. */
const PackMark = () => (
  <g fill="none" strokeLinecap="round">
    <path d="M-5 -5 L5 5 M5 -5 L-5 5" stroke="#1c1a14" strokeWidth={5.5} />
    <path d="M-5 -5 L5 5 M5 -5 L-5 5" stroke="#ff5a3c" strokeWidth={3} />
  </g>
);

/** Drawn about the middle. */
const FIND_MARK = {
  ore: <polygon points="0,-3.6 3.4,0.4 2,3 -2,3 -3.4,0.4" />,
  herb: <path d="M0 3.6 C-4 1 -3 -3 0 -3.8 C3 -3 4 1 0 3.6 Z" />,
  mushroom: <path d="M-4 0.4 C-3.6 -5 3.6 -5 4 0.4 H1.2 V4 H-1.2 V0.4 Z" />,
  spider: (
    <>
      <path d="M-5.5 -3.5 L0 0 L5.5 -3.5 M-6 0.5 H6 M-5 4.5 L0 0.5 L5 4.5" fill="none" stroke="#c9a6ff" strokeWidth={1.3} />
      <circle r={2.6} />
    </>
  ),
  wolf: <polygon points="-3.8,-3.6 -1.4,-1.8 1.4,-1.8 3.8,-3.6 3,1 0,4 -3,1" />,
};

/** Where the story goes next. */
const GoalMark = () => <polygon points="0,-9 6.5,0 0,9 -6.5,0" fill="#ffd45e" stroke="#1c1a14" strokeWidth={1.6} />;

export function HexMap() {
  const open = useUi((u) => u.mapOpen);
  const map = useGame((s) => s.map);
  const p = useGame((s) => localPlayer(s)!);
  // There is no map of the volcano yet.
  const packs = useLostPacks().filter((b) => world.zoneAt(b.pos) === 'thornwood');
  const away = world.zoneAt(p.pos) !== 'thornwood';
  // Drawn again whenever the player changes, which is often enough for this.
  const goal = open ? goalOf(gameStore.get()!) : null;
  if (!open) return null;
  const zone = config.zone;
  const f = zone.forest;
  const side = HEX * 1.3;
  const fc = hexCenter(0, 0);
  const toForest = (x: number, z: number) => ({
    x: fc.x + side / 2 - ((x - f.minX) / (f.maxX - f.minX)) * side,
    y: fc.y + side / 2 - ((z - f.minZ) / (f.maxZ - f.minZ)) * side,
  });
  const oc = hexCenter(0, 1);
  const o = zone.town;
  const oScale = HEX / (o.maxX - o.minX);
  const toTown = (x: number, z: number) => ({
    x: oc.x - ((x - (o.minX + o.maxX) / 2) * oScale),
    y: oc.y - ((z - (o.minZ + o.maxZ) / 2) * oScale),
  });
  // Under the ground is where its door is.
  const onMap = (pos: Vec2) => {
    const inside = world.inside(pos);
    // And the shop is on the far side of the gate.
    const at = inside === 'shop' ? zone.gate : inside ? zone[inside].door : pos;
    return at.z < 0 ? toTown(at.x, at.z) : toForest(at.x, at.z);
  };
  const me = onMap(p.pos);
  const cell = side / map.cols;
  const ridge = map.hexes.find((h) => h.id === 'ridge')!;
  const rc = hexCenter(ridge.q, ridge.r);
  return (
    <Modal title="Map (M)" onClose={() => setUi({ mapOpen: false })} wide>
      <svg className="hexmap" viewBox="-150 -240 470 570">
        <defs>
          <clipPath id="forest-hex">
            <polygon points={hexPoints(fc.x, fc.y)} />
          </clipPath>
          <pattern id="haze" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#3a3f45" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="#4a5058" strokeWidth="3" />
          </pattern>
        </defs>
        {/* Ridge hex */}
        <polygon
          points={hexPoints(rc.x, rc.y)}
          className={`hex ${ridge.status}`}
          fill={ridge.status === 'teaser' ? '#55584a' : 'url(#haze)'}
        />
        <text x={rc.x} y={rc.y - 6} className="hex-label">
          {ridge.status === 'teaser' ? 'The Ridge' : '?'}
        </text>
        <text x={rc.x} y={rc.y + 14} className="hex-sub">
          {ridge.status === 'teaser' ? 'Coming later' : 'Unknown'}
        </text>
        {/* The clearing: the gate, and the way from it to the woods */}
        <polygon points={hexPoints(oc.x, oc.y)} className="hex revealed" fill="#3b5030" />
        <clipPath id="town-hex">
          <polygon points={hexPoints(oc.x, oc.y)} />
        </clipPath>
        <g clipPath="url(#town-hex)">
          <ellipse cx={oc.x} cy={oc.y} rx={HEX * 0.6} ry={HEX * 0.52} fill="#6d5c42" />
          <path d={`M${toTown(zone.gate.x, zone.gate.z).x} ${toTown(zone.gate.x, zone.gate.z).y} Q${toTown(0, -20).x} ${toTown(0, -20).y} ${toTown(0, 0).x} ${toTown(0, 0).y - 40}`} fill="none" stroke="#a58c62" strokeWidth={6} />
          <ellipse cx={toTown(zone.gate.x, zone.gate.z).x} cy={toTown(zone.gate.x, zone.gate.z).y} rx={4.5} ry={7.5} fill="#8fb4ff" stroke="#1c1a14" />
        </g>
        <text x={oc.x} y={oc.y + HEX * 0.72} className="hex-label small">
          {o.name}
        </text>
        {/* Forest hex with fog of war */}
        <polygon points={hexPoints(fc.x, fc.y)} className="hex revealed" fill="#3f5a2e" />
        <g clipPath="url(#forest-hex)">
          {map.explored.map((v, i) => {
            if (v) return null;
            const c = i % map.cols;
            const r = Math.floor(i / map.cols);
            const tl = toForest(f.minX + (c + 1) * map.cellSize, f.minZ + (r + 1) * map.cellSize);
            return <rect key={i} x={tl.x} y={tl.y} width={cell + 0.5} height={cell + 0.5} fill="#8c939a" opacity={0.75} />;
          })}
        </g>
        {FINDS.map(({ kind, color, at }) => (
            <g key={kind} fill={color} stroke="#1c1a14" strokeWidth={0.8}>
              {at
                .filter((n) => isExplored(map, n.x, n.z))
                .map((n, i) => {
                  const pt = toForest(n.x, n.z);
                  return <g key={i} transform={`translate(${pt.x} ${pt.y})`}>{FIND_MARK[kind]}</g>;
                })}
            </g>
          ))}
        {PLACES.filter((a) => isExplored(map, a.x, a.z))
          .map((a) => {
            const pt = toForest(a.x, a.z);
            return (
              <text key={a.name} x={pt.x} y={pt.y} className="area-label">
                {a.name.replace(/^the /, '')}
              </text>
            );
          })}
        <text x={fc.x} y={fc.y - HEX * 0.74} className="hex-label small">
          {zone.name}
        </text>
        {ridge.status === 'teaser' && (
          <line
            x1={toForest(zone.ridge.x, zone.ridge.z).x}
            y1={toForest(zone.ridge.x, zone.ridge.z).y}
            x2={rc.x - 20}
            y2={rc.y + 30}
            stroke="#e8d29a"
            strokeDasharray="6 5"
            strokeWidth={2}
          />
        )}
        <g className="rose" transform="translate(-88 -172)">
          <circle r="34" fill="rgba(0,0,0,0.35)" stroke="#8a7347" />
          <polygon points="0,-27 5,0 -5,0" fill="#e0563f" />
          <polygon points="0,27 5,0 -5,0" fill="#d9cfb4" />
          <polygon points="27,0 0,3.5 0,-3.5" fill="#8d8264" />
          <polygon points="-27,0 0,3.5 0,-3.5" fill="#8d8264" />
          {(
            [
              ['N', 0, -39],
              ['E', 43, 5],
              ['S', 0, 49],
              ['W', -44, 5],
            ] as const
          ).map(([t, x, y]) => (
            <text key={t} x={x} y={y} className="hex-label small">
              {t}
            </text>
          ))}
        </g>
        {packs.map((b) => {
          const pt = onMap(b.pos);
          return (
            <g key={b.id} className="pack-mark" transform={`translate(${pt.x} ${pt.y})`}>
              <PackMark />
            </g>
          );
        })}
        {goal && !away && (
          <g className="goal-mark" transform={`translate(${onMap(goal.at).x} ${onMap(goal.at).y})`}>
            <GoalMark />
          </g>
        )}
        {/* You */}
        {!away && <g transform={`translate(${me.x} ${me.y}) rotate(${(-p.yaw * 180) / Math.PI})`}>
          <polygon points="0,-9 6,7 0,3 -6,7" fill="#ffe27a" stroke="#000" strokeWidth={1} />
        </g>}
      </svg>
        <div className="map-key">
          {FINDS.map(({ kind, label, color }) => (
            <span key={kind}>
              <svg viewBox="-5 -5 10 10" fill={color} stroke="#1c1a14" strokeWidth={0.8}>
                {FIND_MARK[kind]}
              </svg>
              {label}
            </span>
          ))}
          {goal && !away && (
            <span>
              <svg viewBox="-10 -10 20 20">
                <GoalMark />
              </svg>
              {goal.title}
            </span>
          )}
          {packs.length > 0 && (
            <span>
              <svg viewBox="-8 -8 16 16">
                <PackMark />
              </svg>
              Your lost pack
            </span>
          )}
        </div>
      <p className="hint">
        {away ? `You are on the far side of the mage’s gate, at ${zone.volcano.name}.` : 'Gray areas are unexplored.'}
      </p>
    </Modal>
  );
}

// --------------------------------------------------------------------------

const DEBUG_FIELDS: { key: DebugKey; label: string; step: number }[] = [
  { key: 'energyRegen', label: 'Energy regen / s', step: 1 },
  { key: 'autoAttackMultiplier', label: 'Auto-attack damage ×', step: 0.1 },
  { key: 'enemyDamageMultiplier', label: 'Enemy damage ×', step: 0.1 },
  { key: 'shieldBlockChance', label: 'Shield block chance', step: 0.05 },
];

const DEBUG_BUTTONS: [heading: string, buttons: [label: string, action: DebugAction][]][] = [
  [
    'Give',
    [
      ['Materials, fishing rod and flask', { kind: 'giveMaterials' }],
      ['+100 to every skill', { kind: 'giveXp' }],
      ['Iron axe and pickaxe', { kind: 'giveTools', metal: 'iron' }],
      ['Dark iron axe and pickaxe', { kind: 'giveTools', metal: 'darkIron' }],
      ['Wolfhide and Iron Blade', { kind: 'equipSet', set: 'wolfhide' }],
      ['Full iron', { kind: 'equipSet', set: 'iron' }],
      ['Bow and arrows', { kind: 'giveBow' }],
      ['Waystone', { kind: 'giveWaystone' }],
    ],
  ],
  [
    'Do',
    [
      ['Build everything in the camp', { kind: 'buildShop' }],
      ['Open the mine', { kind: 'openMine' }],
      ['Open the gate to the volcano', { kind: 'openVolcano' }],
      ['Give the lens', { kind: 'giveLens' }],
      ['Give the chain', { kind: 'giveChain' }],
      ['Give the lantern', { kind: 'giveLantern' }],
      ['Kill target', { kind: 'killTarget' }],
      ['Full heal, reset cooldowns', { kind: 'fullHeal' }],
    ],
  ],
  [
    'Teleport to',
    [
      ['Shop', { kind: 'teleport', to: 'base' }],
      ['Gate in the clearing', { kind: 'teleport', to: 'gate' }],
      ['Glowing pine', { kind: 'teleport', to: 'heartPine' }],
      ['Goblin clearing', { kind: 'teleport', to: 'clearing' }],
      ['Spider rocks', { kind: 'teleport', to: 'spiderRocks' }],
      ['Raiders', { kind: 'teleport', to: 'raiders' }],
      ['Crypt door', { kind: 'teleport', to: 'crypt' }],
      ['Inside crypt', { kind: 'teleport', to: 'insideCrypt' }],
      ['Wraith', { kind: 'teleport', to: 'wraith' }],
      ['Ogre', { kind: 'teleport', to: 'ogre' }],
      ['Inside mine', { kind: 'teleport', to: 'insideMine' }],
      ['Dark iron', { kind: 'teleport', to: 'veins' }],
      ['Flaming skeletons', { kind: 'teleport', to: 'skeletons' }],
      ['Magma golem', { kind: 'teleport', to: 'golem' }],
      ['Crater floor', { kind: 'teleport', to: 'craterFloor' }],
    ],
  ],
];

/** Live mouse button state, to diagnose camera and movement input on real hardware. */
function MouseReadout() {
  useFrameNow(true);
  const c = controller;
  const on = (v: boolean, label: string) => <span className={v ? 'ok' : 'dim'}>{label}</span>;
  return (
    <div>
      Mouse: {on(c.lmb, 'L')} {on(c.rmb, 'R')} · {c.lmb && c.rmb ? <span className="ok">running</span> : <span className="dim">idle</span>}
      {c.chord && <span className="dim"> · chord</span>}
    </div>
  );
}

export function DebugPanel() {
  const open = useUi((u) => u.debugOpen);
  const fps = useUi((u) => u.fpsShown);
  const tuning = useGame((s) => s.tuning);
  const stats = useGame((s) => s.stats);
  const startedAt = useGame((s) => s.startedAt);
  const now = useGame((s) => s.now);
  const deaths = useGame((s) => localPlayer(s)!.deaths);
  const ogre = useGame((s) => s.flags.ogreDefeated);
  const total = stats.autoAttackDamage + stats.abilityDamage;
  const share = total ? Math.round((stats.autoAttackDamage / total) * 100) : 0;
  const mins = Math.floor((now - startedAt) / 60000);
  const secs = Math.floor(((now - startedAt) % 60000) / 1000);
  return (
    <div className={`debug-panel ${open ? '' : 'collapsed'}`} onPointerDown={(e) => e.stopPropagation()}>
      <button className="debug-head" onClick={() => setUi({ debugOpen: !open })} aria-expanded={open}>
        <span className="debug-caret">{open ? '▾' : '▸'}</span> Debug <span className="dim">(`)</span>
      </button>
      {open && (
        <>
          <label className="debug-row">
            <span>Frame counter</span>
            <input type="checkbox" checked={fps} onChange={(e) => setUi({ fpsShown: e.target.checked })} />
          </label>
          {DEBUG_FIELDS.map((f) => (
            <label key={f.key} className="debug-row">
              <span>{f.label}</span>
              <input
                type="number"
                step={f.step}
                min={0}
                value={tuning[f.key]}
                onChange={(e) => sendDebug({ kind: 'set', key: f.key, value: Number(e.target.value) })}
              />
            </label>
          ))}
          {DEBUG_BUTTONS.map(([heading, buttons]) => (
            <div key={heading} className="debug-group">
              <div className="dim">{heading}</div>
              <div className="debug-buttons">
                {buttons.map(([label, action]) => (
                  <button key={label} onClick={() => sendDebug(action)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="debug-stats">
            <MouseReadout />
            <div>
              Session {mins}:{String(secs).padStart(2, '0')} · Ogre {ogre ? 'cleared' : 'alive'}
            </div>
            <div>
              Auto-attack share of damage: {share}% <span className="dim">(target ~40%)</span>
            </div>
            <div>
              Kills {stats.enemiesKilled} · Deaths {deaths} · Bags recovered {stats.bagsRecovered}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const TOUCH_CONTROLS = [
  ['Drag left', 'Move'],
  ['Drag right', 'Look around'],
  ['Pinch right', 'Zoom'],
  ['Tap ground', 'Go there'],
  ['Tap a thing', 'Go and use it, or loot it'],
  ['Tap an enemy', 'Select it; tap again to close in'],
  ['Abilities', 'Turn you to face the enemy'],
  ['Sprint', 'On or off (drains energy)'],
  ['Weapon', 'Swap blade and bow, by the abilities'],
  ['Hold a finger', 'On gear or an ability, to read about it'],
  ['Tap gear', 'Equip or unequip'],
];

export function HelpPanel() {
  const touch = useUi((u) => u.touch);
  const open = useUi((u) => u.helpOpen);
  if (!open)
    return (
      <button className="help-toggle" onClick={() => setUi({ helpOpen: true })}>
        Controls (H)
      </button>
    );
  return (
    <div className="help-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="panel-title">
        Controls
        <button className="help-close" title="Hide (H)" aria-label="Hide controls" onMouseDown={(e) => e.preventDefault()} onClick={() => setUi({ helpOpen: false })}>
          ×
        </button>
      </div>
      <table>
        <tbody>
          {(touch ? TOUCH_CONTROLS : [
            ['W A S D', 'Move and strafe'],
            ['Double-tap W', 'Sprint (uses energy)'],
            ['Z', 'Draw or put away your weapon'],
            ['X', 'Walk or run'],
            ['Right-drag', 'Turn camera and character'],
            ['Left-drag', 'Turn camera'],
            ['Wheel', 'Zoom'],
            ['Tab', 'Target the nearest enemy'],
            ['Click', 'Target, loot or use'],
            ['Shift-click', 'Loot everything nearby'],
            ['Click gear', 'Equip or unequip'],
            ['1 – 5', 'Abilities'],
            ['6 / 7', 'Drink a potion, once you have some'],
            ['Q', 'Swap blade and bow'],
            ['T', 'Waystone, once you have it'],
            ['E / Shift+E', 'Use nearest / loot all'],
            ['Esc', 'Cancel or close'],
            ['K / M / B', 'Skills / map / bag'],
          ]).map(([k, v]) => (
            <tr key={k}>
              <td className="key">{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">The shop is safe, and you heal there.</p>
    </div>
  );
}
