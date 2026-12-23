# Reclaimer: first playable slice

Working title. A browser prototype that tests one loop: go out past the palisade, gather under danger, come home, and build something. One outpost, one forest zone, wolves, the Mine Ogre, and a rumor board.

## Run it

```bash
npm install && npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173). It plays with a mouse and keyboard or on a phone.

## How to play

You are on your way to a ruined outpost on the edge of the Reach, with a wagon and ten other people, and a cart behind it with the tools, the stores and the money. Goblins come out of the trees, a couple at first and then a few more, one of them with a bow whose arrows you can step out of the way of. While you fight, others make off with the cart. Then it is on to the outpost. Walk out through its north gate into Thornwood, gather wood, ore, and herbs, and bring them home before your bag fills up or you die. Hear out the corporal by the gate, then see Edda, the carpenter. She wants the Lumber Yard working first: chop wood for it, have her repair it, and she saws the planks for everything else. Follow the trail of the stolen cart to find the smith's anvil, have the Forge repaired, and forge the Iron Blade. With that you can beat the Mine Ogre at the old ore camp.

A short scene-setting card greets you once the world loads; sign the charter with your name (or leave it blank to stay the Reclaimer) and press Enter to begin. If you have played before in this browser, it offers to continue instead. The ride can be skipped with a button. If you go down on the road, the others carry you the rest of the way, and nothing is lost. At the gate the corporal hands over the charter, which starts the first quest, and that leads as far as the Iron Blade. Everything after that comes from people: each has something for you to do, when the time comes for it. The rumor board is for word of what has been lost, such as your pack when you die.

| Input | Action |
| --- | --- |
| W A S D | Move and strafe (arrow keys also turn) |
| Double-tap W | Sprint while held, even when set to walk; drains energy |
| Z | Draw or sheathe your weapon, out of combat |
| X | Switch between walking and running |
| Right mouse drag | Orbit the camera and turn your character |
| Left mouse drag | Orbit the camera only |
| Mouse wheel | Zoom |
| Tab | Cycle enemies in front of you |
| Left click | Select a target, loot nearby corpses, or interact with a node, bag, or building |
| Drag in the bag | Move a stack, swap two, or put one on more of the same. The right button takes half. Onto the equipment puts gear on |
| Shift-click / Shift+E | Take everything from your corpses within 10 m, no window |
| 1–5 | Strike, Hamstring, Heavy Swing, Bandage, Kick (interrupt) |
| 6 | Isaude's Mercy: block every blow for 6 seconds, once every 30 minutes (while wearing the Morvane Amulet) |
| 7 | Shoot an arrow, up to 22 m (once you have a bow and arrows) |
| E | Interact with the nearest thing |
| Esc | Clear target, cancel cast, close panels |
| M | Hex map |
| B | Bag and equipment |
| Click gear | Equip a weapon from your bag, or unequip into the bag |
| H | Controls card |
| ` (backtick) | Expand or collapse the debug panel (under your character frame), with `?debug` in the address |

On a phone or tablet the controls switch to touch, upright or sideways:

| Touch | Action |
| --- | --- |
| Drag on the left half | Move, with a thumbstick wherever your thumb lands |
| Drag on the right half | Orbit the camera; pinch there to zoom |
| Tap the ground | Go there, around whatever is in the way |
| Tap a node, body or building | Go to it and use it |
| Tap an enemy | Select it; tap it again to close in |
| Ability buttons | Turn to face the enemy and use the ability |
| Hold a finger on gear or an ability | Read about it |

A compass along the top of the screen shows which way you are looking. North is straight out of the outpost gate, and the map (M) is drawn north up.

Once the Lumber Yard stands, Anna has a job that suits a new arrival better than the ogre does: she writes about old families, and wants to be taken to a crypt the stories put in the western woods. Hear her out, then talk to her again to set out. She keeps up with you, stays out of fights as well as she can, and says what she makes of the place as you go. The dead and the goblins will go for her too. She can be knocked down but not killed: help her up once it is quiet. The button on her frame, under yours, has her wait where she is. Leave her far behind and she walks home, where you can ask her again. Four goblins hold the ground in front of the crypt, one of them a brute: kick its Skullsplitter, or step out of the gold. The tomb at the far end is sealed with lead. Have her cut through it, which takes 24 seconds and wakes more of the dead: keep them off her, then push the lid yourself.

Closer to home, Bess used to cook at an inn named after the supper of a hunter who never came back. He lies in the woods to the east. What is left beside him teaches you to make arrows at the campfire. Show his weathered bow to Edda, the carpenter, and she will string it for you. That takes spider silk, and the spiders live in the old mine, whose mouth the ogre keeps closed until it is dead. The mine also has the richest ore in Thornwood.

Most things can only be made by somebody who knows how. The outpost's lumber yard and forge are still standing, just about, and each stays a ruin until there is somebody to work it with what they need to do so. To have something made, go up to whoever makes it, or anywhere in their workshop: they ask whether you want something done or want to talk. They all came with you for the charter, and none of them has been here before: what they know of the place is what they have been told. All of them are at the outpost from the start. **Corporal Wick** has walked you there and stands by the gate with your charter. Hearing him out starts the first quest and sends you to Edda, and then he goes home. The rest:

- **Edda Rusk** is the carpenter. The Lumber Yard comes first (20 wood in the stash), so that there are planks for everything else. She repairs every building: go up to it and press Repair. She works the Lumber Yard, which is logs, a saw and a workbench out in the open, strings the weathered bow that a dead ranger still has across their knees, in the woods north-east of the gate, and after that makes Hunter's Bows (4 planks, 4 silk) and arrows, twice as many for the same wood and ore as you get at the campfire.
- **Bess** cooks, and wants wolf to try it on. She has a hunter to tell you about as well.
- **Anna Tiller** is a scholar. Once the Lumber Yard stands, she asks to be taken to the crypt. Back at the outpost with the amulet, she decides to stay: once the Lumber Yard and the Forge are working, have Edda build her a Research Station on the empty ground by the east wall (10 wood, 5 planks). Until then the map only shows where you have walked. After that she writes in the names of places, and marks ore, herbs and wolves, wherever you have been. The table there has the same map on it.
- **Joss Hadley** is the smith, so the Forge needs him, and he needs his anvil. It was on the cart. The goblins stopped in the woods some 50 m north-west of the gate, and from there two ruts lead another 60 m to where the axle broke, with three things to find on the way. Two goblins mind the cart. Kill them and search it: the anvil was too heavy to carry, and everything else has gone over the ridge. Tell Joss, and he fetches it home. Later he asks for 5 wolf pelts, makes them into your first Wolfhide Jerkin, and works leather from then on.
- **J. Pell** keeps the party's accounts. The mine is part of the charter, and what is to pay for it. Once the Forge stands he asks you to deal with the ogre in front of it. After that he has a list: burn the spider nests in the near galleries, shore up three cracked roof timbers (4 planks each) and mend the ore cart (4 planks, 8 ore). Planks and ore for these come out of your bag. Tell him what became of the money, too, and he and Anna work out who has it: whoever is in Castle Drenn, a ruin beyond the ridge. The way there ends at the pass for now.
- **Tam Brock and Old Hob**, the miners, go up to the mine once Pell hears it is ready. They send 1 ore to the stash every 30 seconds, also while the game is closed, until there are 60. No more spiders hatch in the near galleries, but the deep one still has them, and their silk.
- **Garrick and Nessa Holt**, the woodcutters, go to the old mill once it works. It stands on a stream that falls from the ridge and ends in a pond, north-east of the gate beyond the eastern rocks. Edda asks for it once the Lumber Yard and the Forge stand: burn the goblins' totem (no more goblins come after that), chop up two fallen pines on the way there, patch the roof (8 planks) and mend the saw (4 planks, 8 ore), which the water wheel drives. They send 1 wood to the stash every 30 seconds until there are 60.

Walk up and press Talk. An exclamation mark over somebody's head means they have a quest for you, a speech bubble that they have something new to say, and a check mark that you have what they asked for: the button then says Turn in, and that comes before anything else they have to say. With nobody's help you can still use the campfire.

A quest starts when you hear somebody out, and anything you have already done for it counts. Dying pins word of your pack on the board, and Accept quest there puts it in the log. Its name and first step come up across the middle of the screen, and so does its name when it is done. The current step of each tracked quest shows under your health, and the quest log (J) has every step so far. Untick Track there to keep a quest off the screen. Quests live in `src/config/quests.json`.

Tips:

- Abilities need your target within melee range and roughly in front of you (a 120° cone). With nothing selected, an ability picks the nearest enemy in range. Auto-attack runs whenever you are in range and facing your target.
- Moving cancels Shoot, Bandage, and gathering, but not Heavy Swing. Taking damage breaks gathering and Bandage.
- Bandage costs one herb from your bag. At the stash, click a stack to send it across, whole, by half or one at a time, or drag it to where you want it. Depositing never takes your gear. Gear in your bag can also be scrapped there for about half its materials, which go into the stash, one piece at a time or with Scrap all. What you are wearing is never touched. So can the buckles and burial swords the Morvane dead leave behind: they are no use as they are, but there is iron in them.
- Wolves and goblins can drop herbs, wolf pelts, and wolf meat. The crypt's dead drop grave goods. A gold sparkle marks a corpse with loot: click it (or press E) to open one loot window over every corpse of yours nearby, then take single items or Take all. Shift-click (or Shift+E) skips the window and takes everything. Unlooted items vanish when the creature respawns.
- When something is in reach, a badge beside your character names what E does: Chop, Mine, Harvest, Loot, and so on.
- Ore sits in clusters: the eastern rocks, the stony rise, and the creek ford, with two rich veins by the mine in the old ore camp.
- Young pines (tier 1) can be chopped from the start. The big old pines of the forest are tier 2: they need an Iron Axe, in your hand or your bag, and give more wood.
- A building takes 30 seconds to repair once paid for, with a bar over its hammer. The work goes on while you are away.
- Joss makes the first Wolfhide Jerkin for the 5 pelts he asked for. Worn in the chest slot, it cuts damage taken by 15%. After that the Forge stitches more (5 pelts), a Wolfhide Helmet (3 pelts, 5%), and a Wolfhide Satchel (6 pelts): 3 more bag slots, kept for good even if you die. Iron armor goes over hide, so it takes pelts as well: 1 for the shield, 2 for the helmet, 4 for the armor.
- At first the Forge knows only the Iron Blade. The rest are in the miners' smithing notes, locked in a strongbox at the old ore camp. Loot its key from the Mine Ogre, open it, and take the notes to Joss. Once he has read them he can make an Iron Axe (12 damage, fells old pines), Iron Shield (10% less damage taken), Iron Helmet (10%), and Iron Armor (25%). Armor from every slot adds up. Orders queue and run one at a time. What is finished is laid out on a table beside the workshop: walk up and press E, or click it, to take it.
- You start with a Wooden Sword (10 damage). Unarmed you hit for 4. The Forge's Iron Blade (14 damage) lands in your bag; click it to equip, and the old sword goes back in the bag.
- If you die, your bag and your equipped gear drop where you fell, and you wake empty-handed. A rumor about it goes up on the board. The pack never expires, and picking it up puts your weapon back in your hand.
- The campfire makes a new Wooden Sword for 5 wood, so a death never leaves you stuck. It also roasts wolf meat into a meal: click it in your bag, outside a fight, for more health and faster energy for 15 minutes. Between fights you recover slowly, and half as fast again on a full stomach (`restingEnergyRegenPerSecond` and `healthRegenPercentPerSecond` in `player.json`, `restMultiplier` in `items.json`). Eating again starts the time over, except within a minute of the last meal, when it would be wasted. Dying ends it. Once you have found the hunter it also makes 10 arrows (2 wood, 1 ore). It uses what is in your bag first, then the stash.
- Shoot takes 1.2 seconds, and moving spoils it. New arrows go in your quiver, which holds 30, then in your bag. They are used up, though each one that hits has a 20% chance to be found whole on the body. With a bow on your back, your blade hangs at your hip. The bow has a slot of its own, so your blade stays ready: the first blow in reach puts the bow away.
- Goblin archers keep their distance and shoot at where you are standing. Move while the arrow is in the air and it misses. Up close, Kick stops them drawing.
- Mine spiders hang from the roof until you walk under them. Each usually leaves one or two silk.
- An enemy that gives up the chase can't be hurt until it is back at its post. Then it can be fought again, at full health.
- The Mine Ogre winds up Crushing Blow every 12 seconds. Watch its cast bar and the red area in front of it, then step out or around. Kick can't stop it.
- Earthshatter is the ogre's bigger attack. It hits everything within 9 meters, on every side. When the ogre glows gold and a gold circle fills the ground around it, Kick (5) it, which also leaves it reeling, or run out of the circle before it is full. Kick has an 8 second cooldown and ignores the global one.

## Saving

Progress is kept in the browser by itself: a moment after anything worth keeping, every five seconds, and when you leave the page. There is one save per browser, and only the last tab opened writes to it.

You come back where you left off, or at the way in if you were underground. Buildings, work orders and cooldowns go on while you are away, but a meal waits for you. Enemies are back at their posts, though anything dead or gathered stays that way until its usual time.

To play on somewhere else, copy a save code from the menu in the corner and load it on the opening screen there. It is a copy, not a link: each device goes its own way from then on.

- `src/core/save.ts` says what a save holds and checks one before it is used. It keeps what the player did, never stats or prices, so tuning reaches old saves. When its shape changes, raise `SAVE_VERSION` and add a step to `UPGRADE`.
- `src/core/saveCode.ts` turns a save into text and back: JSON, compressed, with a checksum. Anyone can read or edit one.
- `src/client/save.ts` decides when to save, and where.

## Sound

The menu in the top right corner has volumes for music and effects, kept for your next visit. Nothing plays until you sign the charter, because browsers don't allow it before a click or a key press.

- `src/client/audio/music.ts` picks the music: a piece for each of the outpost, the forest, the crypt and the mine, one each for fights in the open, in the crypt and in the mine that last more than a few seconds, and one for the ogre. Rain falls outdoors, and the campfire crackles.
- `src/client/audio/effects.ts` says which sound goes with what.
- `art/hand_drum.py` makes the few taps on a hand drum for taking on a quest, from recordings. `art/fanfares.py` holds the other short pieces of our own: a horn call for turning one in, trumpets when a building is finished, war drums when goblins spring an ambush, and full brass when the ogre falls.
- `art/sounds.py` cuts, levels and packs the recordings. All the short effects are in one file, `effects.mp3`.

## Tuning

Every number lives in JSON under `src/config/`, so tuning never needs a code change:

| File | Holds |
| --- | --- |
| `abilities.json` | Costs, cast times, damage multipliers, GCD, the amulet (`mercy`: `wardSeconds`, `wardBlockChance`, `cooldown`) |
| `player.json` | Health, energy, regen, speed, sprint, bag size, weapon and auto-attack damage |
| `items.json` | Gear (weapon damage or armor per item), unarmed damage, campfire recipes, meals (health, energy, how long) |
| `enemies.json` | Health, damage, speed, aggro, leash, flee chance, loot, ogre special attacks |
| `nodes.json` | Gather times, yields, respawn times, action prompt verbs |
| `buildings.json` | What repairing each building costs and how long it takes, how it looks before, work orders, work order speed |
| `zone-forest.json` | Intro text; outpost, node, pack, camp, and area positions; decor and fog settings |
| `crypt.json` | The Morvane crypt: taking Anna there, goblins, rooms, zombies, tomb, and where it all stands |
| `road.json` | The ride to the outpost and the ambush: who walks where, what they say, who attacks and when |
| `mine.json` | The old mine: rooms, timbers, fungus, cocoons, ore, and spiders |
| `jobs.json` | Things to put right, such as the nests and props in the mine: where, what each costs and how long it takes. Also what the miners bring, how fast, and when they stop |
| `people.json` | The people of the party: where they stand and work, everything they say and in what order. `trade` is what they make things at, and what they say when you come up to them. Which building needs whom is `worker` in `buildings.json`, who repairs them is `builder` there, and the fight at the cart is `cart` in `zone-forest.json` |
| `rumors.json` | What the board says of a pack you dropped |

The debug panel is hidden unless the address ends in `?debug`, on the live site and when you run it yourself. Backtick opens it. It edits energy regen, auto-attack damage, enemy damage, and work order speed live. It can also give materials, kill your target, fully heal you, equip a full gear set (wolfhide with the Iron Blade, or full iron), give you the bow with arrows, and teleport you to the ogre, the crypt, the old hunter, the mine, or back to base. It shows the session timer and auto-attack's share of your damage (the spec targets about 40%). Equipping a set replaces what you're wearing and leaves your bag alone. Teleporting sends anything chasing you home, and puts you just outside the ogre's notice.

## Architecture

```
src/
  core/      Game core. Plain TypeScript, no Three.js or DOM.
    game.ts      State, intent validation, 10 Hz tick, combat, AI, gathering, buildings, rumors
    world.ts     Terrain height, colliders, decor layout (shared with the client)
    channel.ts   The single message boundary: intents in, state and events out
    types.ts     Entities, intents, events, and channel messages
  config/    Tuning JSON
  client/    React app: react-three-fiber scene and HTML HUD in one tree
    controller.ts  Input, local movement prediction, orbit camera
    touch.ts       Fingers: thumbstick, camera, pinch and taps
    store.ts       Latest snapshot, event bus, UI state
    scene/         Terrain, forest, outpost, entities
    hud/           Frames, action bar, bag, nameplates, panels, map, debug
```

- The core owns all state. The renderer and HUD only read snapshots and send intents.
- Everything, the player included, is an entity with an id, so a second player is another entity.
- The client predicts its own movement and streams positions. The core validates speed and collision and sends a correction when it disagrees.
- Work orders store finish timestamps, so they keep running while you are out in the zone.
- `channel.ts` is shaped like the WebSocket protocol a server would speak. Porting the core to Go means replacing `createLocalChannel` with a socket; the renderer, HUD, and message shapes stay the same.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm test` | Run the core tests (Vitest) |
| `npm run test:e2e` | Play the game in a browser (Playwright), as described below |
| `npm run look` | Take pictures of places in the game |
| `npm run moves -- run` | Lay a movement out frame by frame |
| `npm run typecheck` | Type-check everything |
| `npm run build` | Type-check and build to `dist/` |

## Browser tests

The tests in `e2e/` run twice: on a desktop with mouse and keys, and on a phone-sized screen with touch. Anything a player can see or press should be checked both ways. Write each test once with the helpers in `e2e/play.ts`, where `play.press()` is a click or a tap. The phone is Chromium at an iPhone's size, so what only Safari does still needs a real one. They take a few minutes without a graphics card, since only `scene.e2e.ts` draws the 3D view: it checks that something is there, not that it looks right.

Once per machine, run `npx playwright install chromium`.

## Checking art by eye

Two tools play the real game and save pictures in `shots/`, which Git ignores:

- `npm run look` pictures every place in its list, or only those named: `npm run look -- crypt hero --gear iron`. Use `--at=x,z,facing` for anywhere else, `--built` to see every building repaired, `--graphics low` for how it looks without detailed lighting, `--phone` for a phone's screen, and `--hud` to keep the HUD.
- `npm run moves -- heavySwing` puts one movement on a sheet, with the time of each frame. It steps the game's clock, so the timing is exact however slow the computer is. Choose the side with `--from side|front|back`, and the detail with `--every` (ms) and `--frames`.

When you add a place or an animation, add it to the list at the top of `tools/look.ts` or `tools/moves.ts`.

## World art

Everything is our own, built in Blender by eight scripts: `art/forest.py` (trees, rocks, undergrowth, silverleaf, soil), `art/outpost.py` (the outpost, its buildings, and the old ore camp), `art/creatures.py` (the wolves, the ogre, the spiders and the mules), `art/undead.py` (the goblins and the crypt's dead), `art/crypt.py` (the crypt inside and out, and what its visitors left), `art/mine.py` (the mine, the old hunter and his arrows), `art/hero.py` (the hero, with every outfit and weapon) and `art/folk.py` (the people of the outpost, on the hero's bones). They share `art/kit.py` and `art/body.py`. To change something, edit the script and rerun it from the repo root. You don't need Blender installed, only [uv](https://docs.astral.sh/uv/):

```bash
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/forest.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/outpost.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/creatures.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/undead.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/crypt.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mine.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/hero.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/folk.py
```

The outpost's models also have textures, and worn edges on their timbers and stones. A color there says what it is painted on, such as `Paint((0.165, 0.128, 0.094), "wood")`, and `art/kit.py` works out where on the texture each piece lies. The other scripts can have the same: set `Builder.detailed = True` and name the surfaces. The textures, and those of the ground, are made by a script too:

```bash
uv run --python 3.13 --with numpy --with pillow art/surfaces.py
```

It writes `surfaces.webp` and `ground.webp`: shade and height only, since the color is the model's own. `src/client/scene/surfaces.ts` puts them on, and says how deep, rough and metallic each one is. `Post.tsx` does the shadow in corners, the glow and the grading. Those, and the shine, are only there with Detailed lighting on, which phones start without. It is a switch in the menu (`src/client/graphics.ts`).

Then compress what they wrote, which roughly halves the download:

```bash
npm run pack-models
```

They write to `public/models/forest`, `outpost`, `crypt`, `mine` and `creatures`. The seeds are fixed, so only what you change in the script changes. Old pines have a lighter `_far` version for the distance. The hero and creatures have skeletons, mostly posed in code by `src/client/scene/hero.ts` and `creatures.ts`. `src/client/scene/Outpost.tsx` places the outpost and camp; `Forest.tsx` places the rest and holds the wind, mist distance and drizzle; the light is in `Scene.tsx`. `Road.tsx` drives the wagon, `Crypt.tsx` places the crypt, and `Mine.tsx` the mine and the hunter.

The hero's idles, walk, runs, sprint, armed strafe, attacks, block, door-opening and everything with the bow, getting up from a knee, the ogre's blows and roar, how the ogre, goblins and dead fall, and how the crypt's dead rise, stand, walk and attack, are [Mixamo](https://www.mixamo.com) clips, baked onto our skeleton as JSON in `src/client/scene/clips`. To add or replace one, download it as FBX and run the command below. Goblins and the ogre borrow the hero's clips. Mixamo has nothing on four legs, so the wolf's walk, trot and gallop are worked out in `src/client/scene/wolf.ts`, which plants each paw and bends the leg to reach it. The spider's eight legs are worked out the same way in `spider.ts`, and the mules' walk in `Road.tsx`.

```bash
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mixamo.py path/to/clip.fbx run
```

Keep the FBX files out of the repo: Mixamo lets a game ship its animations, but not redistribute the originals.

## Not in this slice

Classes, levels, skills, followers, more zones, threat tables, party play, accounts, and multiplayer.

## Deploying

`.github/workflows/pages.yml` runs the tests, builds, and publishes to GitHub Pages on every push to `main` (or by hand from the Actions tab). The site is served at `https://<owner>.github.io/<repo>/`; the workflow passes that sub-path to Vite as `BASE_PATH`. Pages must be set to deploy from GitHub Actions (Settings → Pages → Source).

To try the production build locally under the same sub-path:

```bash
BASE_PATH=/reclaimer/ npm run build && BASE_PATH=/reclaimer/ npx vite preview
```

Then open http://localhost:4173/reclaimer/.

## Credits

All the models are our own (see World art). The music and sounds are by others, who gave them to the public domain (CC0), except for the fanfares, which are ours: see [public/audio/CREDITS.md](public/audio/CREDITS.md).
