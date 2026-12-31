import { expect, test } from './test';

test('every blow that can be stepped out of is marked on the ground while it is coming', async ({ play, page }) => {
  // three.js tells its dev tools about every scene there is.
  await page.addInitScript(() => {
    const tools = new EventTarget();
    const scenes: unknown[] = [];
    tools.addEventListener('observe', (e) => void ((e as CustomEvent).detail.isScene && scenes.push((e as CustomEvent).detail)));
    Object.assign(window, { __THREE_DEVTOOLS__: tools, scenes });
  });
  await play.start();
  const marks = await page.evaluate(async () => {
    interface Thing { name: string; visible: boolean; parent: Thing | null; traverse(f: (o: Thing) => void): void }
    const { scenes } = window as unknown as { scenes: Thing[] };
    const { game, controller } = window.__reclaimer;
    const shown = (name: string) => {
      let is = false;
      for (const s of scenes)
        s.traverse((o) => {
          if (o.name !== name || !o.visible) return;
          let up: Thing | null = o;
          while (up?.visible) up = up.parent;
          is ||= !up;
        });
      return is;
    };
    const frames = async (n: number) => {
      while (n--) await new Promise((r) => requestAnimationFrame(r));
    };
    for (const type of Object.values(game.cfg.enemies.types)) type.aggroRadius = 0;
    const hero = game.state.entities['player-1'];
    const out: Record<string, boolean[]> = {};
    for (const [type, { specials }] of Object.entries(game.cfg.enemies.types)) {
      const enemy = Object.values(game.state.entities).find((e) => e.type === 'enemy' && e.enemyType === type);
      if (enemy?.type !== 'enemy' || hero.type !== 'player' || !specials) continue;
      // From further off they are lost in the mist.
      game.placePlayer(hero, { x: enemy.pos.x, z: enemy.pos.z - 9 }, 0);
      Object.assign(controller, { pos: { ...hero.pos }, yaw: 0, camYaw: 0 });
      for (const sp of specials) {
        if (sp.arrowSpeed) continue;
        const before = shown(sp.id);
        const during = () => {
          enemy.cast = { kind: 'cast', name: sp.name, ability: sp.id, interruptible: sp.interruptible, startedAt: Date.now() - 500, endsAt: Date.now() + 60_000, targetId: 'player-1' };
        };
        let seen = false;
        for (let i = 0; i < 60 && !seen; i++) {
          during();
          await frames(1);
          seen = shown(sp.id) && (!sp.interruptible || shown(`${sp.id}-fill`));
        }
        enemy.cast = null;
        for (let i = 0; i < 60 && shown(sp.id); i++) await frames(1);
        out[`${type} ${sp.id}`] = [before, seen, shown(sp.id)];
      }
    }
    return out;
  });
  expect(Object.keys(marks)).toContain('magmaGolem eruption');
  for (const [blow, seen] of Object.entries(marks)) expect(seen, blow).toEqual([false, true, false]);
});
