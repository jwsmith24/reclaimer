# A volcanic mine to walk around in

A second zone: a path down inside a volcano, with a dungeon halfway. The lava field was another option for it. Nothing here is part of the game: it borrows the hero, the camp and the gate from it, and saves nothing.

```bash
npm run mines           # try them
npm run mines -- build  # one folder that runs from anywhere, in prototypes/mine/dist
```

| Land | What it tests |
| --- | --- |
| Volcano | One path down around the inside. The deeper, the better the ore and the worse the heat. The lake comes up over the floor every minute, all but one rock |
| Foundry | The dungeon, through a door in the volcano's wall. A crucible pours over the bridge to the last hall. The Frost Ward there makes the heat of the floor bearable, and a back door opens onto the lowest path |
| Lava field | Wide and open. The lava rises and falls, and the best ore is where only low lava lets you go |

What was mined, taken and opened stays so between the volcano and the foundry. The buttons at the top start over.

`main.ts` has the hero, the camera, mining and the camp; `lands.ts` the three lands; `rock.ts` how stone and lava look.
