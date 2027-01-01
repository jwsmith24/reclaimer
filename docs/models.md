# Making models

How to add a model, or improve one, so that it belongs with the rest. The numbers are what the models in the repo have today.

## The look

- **New models are generated on our own machines and finished in Blender.** Hunyuan3D makes the sculpt from a picture, and Blender makes it fit for the game: see [Generated models](#generated-models). The flaming skeleton was the first, then the magma golem, the ogre, the goblins, and the wraith with the lantern that hurts it. The hero's face, clothes, vest, wolfhide and iron armor are generated too.
- **Older ones are built by a script** in `art/`, and stay that way until there is a reason to replace them. Improve the script that is there before starting over: the shape and character of what players know should survive. All that follows about `kit.py`, `gear.py` and the rest is for these.
- **Dark fantasy, muted.** Colors are dark and low in saturation, and written as linear RGB. Brass, blood, amber and magic are the only bright things, and there is little of each.
- **Worn.** Things have been used: dents, nicks, patches, dirt toward the ground, lighter edges where hands and weather have been.
- **It reads at 8 m first.** That is where the camera is. Get the outline and proportions right, then the big forms, then the detail. Detail on wrong proportions looks worse, not better.

## Generated models

1. **Start from one clear picture**: the whole body, from the front or a little to one side, with nothing cut off and the background removed. If the face matters, make the head from a close-up of its own and put it on the body in Blender.
2. **Generate the shape and the texture** with Hunyuan3D 2.1, run locally. They come out at 600,000 triangles or more: keep that as the sculpt the detail is baked from.
3. **Take it apart in Blender.** What is held is a piece of its own. Mend what the picture didn't show: backs, the far hand, whatever was fused together.
4. **Reduce and bake.** 12,000 triangles was enough for the flaming skeleton, sword and shield included. Everything shares one material and one 1024 set of pictures: color, normals, and glow if it has any.
5. **Straighten it.** Our clips expect a body that faces ahead with straight legs and hanging arms, as in `BONES` in `art/hero.py`. Undo the pose of the picture before giving it bones.
6. **Give it our bones**, by the names in `ZOMBIE_BONES` in `art/undead.py`, so that it shares the hero's clips. Armor follows one bone. Shoulder plates go half with the chest and half with the arm. A skirt goes with the thighs. A sword goes with `hand_r` and a shield with `fa_l`.
7. **Export** without animations to `public/models/creatures`, with WebP pictures and white vertex colors, which `art/lighten.mjs` needs. Then `npm run pack-models`, which uses Meshopt: the game doesn't read Draco.

A body built nothing like the hero's needs moves of its own: the hero's walk made the golem bounce. `src/client/scene/golem.ts` puts his feet where they should be and bends his legs to reach.

**Pieces for the hero** go in `art/sculpts/`, one file each, already reduced, baked, in place and tied to the bones. `made=[...]` at the end of `art/hero.py` puts them in `hero.glb`. The mage's face and clothes are there too, and `mage()` in `art/folk.py` adds his hands, spectacles, collar, neckcloth and the tail of his hair. Where a sleeve and a coat touch in the sculpt they come out as one: cut them apart before tying them to the bones, or the coat follows the arm. The script still draws the old clothes, vest and plate, but only to fit the other pieces to: they are not exported. What lies on an outfit, like the amulet and the straps, has a piece for each (`strap_vest`, `strap_plate`) and is laid on the sculpted one. The belts over the iron armor and the wolfhide (`belt_plate`, `belt_jerkin`) are drawn by the script too: a sculpted one comes out uneven. So are the wolfhide's tufts and lacing (`fur_jerkin`): sculpted fur is a smooth lump.

**A mouth that opens** needs a cut along the lips only, with a dark bag behind it and teeth added by hand. Let the jaw bone's hold fade out over the cheek, and it stretches as skin does. The picture generator won't point tusks upward, so paint the face without any and add them in Blender. The ogre's `soles` in `creatures.ts` are where his feet meet the ground: measure them again for a new body.

**Something with no legs** still needs bones where they would be. The wraith, which is no longer in the game, had a robe that hung from three in a row and trailed behind as it glided. A see-through body shows its own insides unless its depth is drawn first.

**New bodies for old bones.** To give something a new body without touching its moves, keep the joints where they were and bend the sculpture to them: one turn and one stretch for each bone, blended by the same weights that will move it. The goblins were painted far too tall, and this gave them their short legs. Look for pieces that are separate in the sculpture, such as the brute's shoulder guards, and tie each to one bone.

**The camp's machines** are in `public/models/machines`. `art/machines.py` does all of it by itself, from the folder the sculpts are in: it reduces them, bakes the detail, lightens the colors, which are painted for a shine the game doesn't have, and picks out what glows. `MachineModel` in `Forest.tsx` draws them, and its `glow` is how hot they are.

**Ore** is in `public/models/ore`, a file for each kind, with three meshes by name: `ore` (the whole heap), `lump` (a loose piece, which `src/client/scene/ore.ts` lays all over it and takes off as it is mined) and `spent` (broken off low, with bare stone showing). They share one set of pictures: color at 1024, normals and glow at 512. The right-hand fifth of it is kept free for the loose pieces and the bare stone. The foot goes 0.3 m into the ground, for slopes.

**Clothes for the hero** come out best from a picture of them on a plain white mannequin. The metal picture and the color tell the mannequin from the clothes. Move stiff pieces as a whole: a plate has two skins, and pushing single points out sends one through the other.

`Rig` keeps the material of a model that brings its own colors, and `setEmissive` flares its own glow when it is hit. The sculpts and Blender files are too big for the repo, so keep them somewhere safe.

## The way of working

This is for models built by a script. The commands for packing and looking are the same for all of them.

```bash
uv run -q --python 3.13 --with bpy==5.3.1 --with numpy art/hero.py     # build it (some scripts take names: art/folk.py mage)
npm run -s pack-models                                                  # compress it, and make its _far version
npm run model -- hero --show face,clothes,plate                         # look at it, and see what each piece costs
npm run model -- hero --show clothes,plate --clip run                   # and moving
npm run moves -- run --gear iron                                        # and in the game
```

A helper in `kit.py`, `body.py`, `gear.py` or `sculpt.py` is shared. After changing one, rebuild something else that uses it and check that its file is byte for byte what it was, or that you meant the difference. Seeds are fixed, so it will be.

**Axes.** Work in the game's: `G(x, y, z)` is meters to the creature's left, up, and the way it faces. The hero is 1.85 m tall with their feet at 0. Everybody shares the hero's bones (`body.py`), so they share the clips too.

## Building blocks

| For | Use | From |
| --- | --- | --- |
| Bodies, and clothes that lie close | `Hull`, `Lump`, `Capsule` blended into one skin | `body.py` |
| Creases, muscles, knuckles, seams, dents | `carve(...)`, with `groove`, `ridge` and `texture` | `sculpt.py` |
| Cloth, hide or plate with a thickness | `cloth_shell`, `shell` | `gear.py` |
| Anything forged or whittled | `loft`: cross-sections along a line. `squared` is a section with its corners taken off | `gear.py` |
| Anything turned: bosses, pommels, cups | `lathe` | `gear.py` |
| Ring mail | `mail` | `gear.py` |
| Fur and hair | `lock` | `gear.py` |
| Rope, bindings, wrapped grips | `rope`, `tube` | `gear.py`, `kit.py` |

**Say what a color is the color of**: `of("leather", (0.10, 0.06, 0.03))`. The surfaces are skin, cloth, leather, metal, hair, gloss, wood, bark, stone and bone. `src/client/scene/surfaces.ts` gives each its shine and grain. A color that doesn't say is drawn flat, which looks like plastic next to the rest.

**Relief.** `carve` cuts the detail into a dense copy of the shape and bakes it into a small picture that the light one wears. Use it for what is too fine for triangles. A piece can have only one, 1024 pixels square. Whatever in the piece wasn't carved stays flat, and `mail` adds its rings below the carved part of the picture.

## What makes it look finished

- **Nothing is as thin as paper.** Cloth and hide are 4 to 6 mm thick, plate 4 mm, and you can see the edge.
- **No knife edges.** Forged edges have a bevel, and plate a rolled rim (a tube of 4 mm radius).
- **Things are held on by something.** Rivets, buckles, straps, bindings. A blade goes into a guard, and a head onto a haft with a wedge in it.
- **Folds come from somewhere**: from a belt, an elbow, a seam. Folds spread evenly look like corrugated iron.
- **Faces** need lids, brows, a jaw that opens and eyes that sit in sockets. The bones for them are in `FACE_BONES` in `art/hero.py`, and `src/client/scene/face.ts` moves them. Tusks and teeth come out of gums, not out of a lip.
- **Hands close** round what they hold. Check the grip from both sides.

## Nothing pokes through

This is what people notice first.

- **Measure, don't guess.** Whatever hangs on an outfit is placed on *that* outfit's surface. `pouches` in `art/hero.py` casts a ray at the finished vest, jerkin or breastplate to find it. The same place in the air for all three was right for none of them.
- **What goes over must cover what is under.** If plate goes over a leather bracer, make it wider than the bracer, all the way round.
- **Skirts follow the thighs completely** by 20 cm below the belt (`swing`). At three quarters, a raised knee comes through.
- **What goes round the trunk follows the trunk.** Left to find the closest skin, the sides of a belt find the hands. Use `trunk`.
- **Rigid things follow one bone.** Joints get their own cup, which overlaps both neighbors.
- **Look at it moving**: `run`, `sprint`, `kick`, `kneelUp` and `slash`, for every outfit it can be worn with. Standing still proves nothing.

## Pieces

The hero is many meshes on one skeleton in `hero.glb`, and `dressHero` in `src/client/scene/hero.ts` shows those whose names it is given. A thing for the right hand is drawn once along its own axes with `Held`, placed in the fist, and named for what the game calls it: the piece `hammer` shows when the hero is `holding` a `hammer`. A thing that is also carried has another piece for that: `axe`, and `axe_back`.

## What it may cost

| | Triangles | Packed file |
| --- | --- | --- |
| Wolf, spider, or anything else met in numbers | 16,000 to 21,000 | 0.6 to 0.9 MB |
| Generated and met in numbers (goblin, archer, brute) | 9,000 to 12,000 | 0.5 to 0.6 MB |
| Generated, with its own pictures (the flaming skeleton) | 12,000 | 0.7 MB |
| Met alone, generated (the wraith) | 9,500 | 0.7 MB |
| Carried, generated (the lantern) | 1,400 | 0.15 MB |
| A machine at camp, generated | 6,500 to 8,000 | 0.4 to 0.5 MB |
| A big one, generated (the Foreman, `magmaGolem`) | 15,000 | 0.9 MB |
| A big one, met alone (the ogre) | 18,000 | 0.8 MB |
| Someone met face to face and close up (the mage) | 49,000 | 2.5 MB |
| The hero's body in the heaviest outfit: face, hair, clothes and wolfhide | 66,000 | |
| A set of armor | 10,000 to 31,000 | |
| Something held | 800 to 2,600; the shield 4,500 | |
| Everything the hero can wear or carry | 146,000 | 6.4 MB |

Pictures cost far more on the graphics card than in the file: one of 1024 takes 5.6 MB there and one of 2048 takes 22 MB, whatever it was packed to. Make them 1024, and roughness 512.

Every body also gets a `_far` version from `pack-models`, with about a quarter of the triangles or fewer, for when it is some way off. It is made automatically, but look at it. An iPhone holds 60 frames a second in the thornwood and the foundry with all of this, but without much to spare when it is hot or saving power. What costs a phone most is the number of separate drawings and of things to put in place each frame, more than their triangles, so treat these as ceilings rather than room to grow into.

## How it moves

- **Start from a recording.** A body posed only by sine waves looks like a robot, however carefully they are tuned. [Mixamo](https://www.mixamo.com) has the most clips and needs an Adobe account. Quaternius' [Universal Animation Library](https://opengameart.org/content/universal-animation-library) is CC0 and needs nothing. `art/mixamo.py` bakes either onto our bones; how is at the top of the file. Keep the originals out of the repo.
- **Then put the hands where they belong.** A recording doesn't know where the counter is. Pose the body from the clip first, then reach from there to whatever is touched, and let go again when it isn't (`place` in `src/client/scene/Shop.tsx`).
- **Nothing starts or stops at once, and not all of it together.** The eyes and head lead, the trunk follows, and a hand travels in an arc.
- **Never the same twice in a row.** Change from one clip to another, or its mirror image, before a loop is noticed.
- **What belongs together shares a cause.** While the mage talks, his jaw and his nods come from the same made-up syllables.
- **Four and eight legs** are worked out in code, planting each foot: `wolf.ts` and `spider.ts`.

## Before calling it done

- [ ] It reads at 8 m, by day and by firelight: `npm run look`
- [ ] All four sides, and close up: `npm run model`
- [ ] Nothing pokes through, in every outfit, in `run`, `sprint`, `kick` and `kneelUp`
- [ ] Every color says what it is the color of, unless it brings its own pictures
- [ ] Hands close round what they hold
- [ ] It is within what it may cost, or there is a reason
- [ ] The `_far` version still has the outline
- [ ] Models that share a helper you changed are as they were, or better
- [ ] `npm test`, `npm run build` and `npm run test:e2e`
