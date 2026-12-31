# Pokémon packs

A Pokémon pack adds Pokémon of your own making to the game: new species, fakemon, or new forms of the game's Pokémon. Each
one has its own name, stats, types, abilities and moves, and can have its own 3D model and sprites. Pack Pokémon show in the
launcher's Pokédex as well.

## Make or install a pack

1. In **Packs**, press **New pack**, name it and choose a starting Pokémon. Use **Add Pokémon** to put several entries in the same pack.
2. Change **Details**, **Moves** and **Evolution**. Under **Appearance**, drag the model to turn it, switch between regular and shiny and adjust the hue or battle lighting. You can also supply a model, sprites or a cry. Changes to colors leave the original files alone.
3. Choose **Save changes**. If another program changed the same pack, reload before editing again. **Disable** leaves the files and their reserved numbers in place.
4. In **Story editor**, choose your Pokémon for a starter, gift or opponent. You can also choose it as a starter on a new game, evolve into it or allow **Pokémon packs** in the randomizer.

**Export pack** saves one ZIP containing the definitions and supported model, sprite and cry files you added. It leaves out the `originals` folder, local settings and saves. Use only files you can share. To install, choose **Import ZIP** or drop the ZIP on Packs. A ZIP must contain a single pack with at most 4,096 files and 128 MiB of unpacked data. An import cannot replace an existing pack folder. To share with a group, see [the shared library](story-editor.md#share-a-version-or-pack).

## Where packs go

Choose **Open folder** on the **Packs** tab. Each pack is a folder there, and each Pokémon in it has a folder
of its own:

```
mods/pokemon/
  moon-pack/
    pack.json            optional metadata, custom moves and abilities
    moonfang/
      pokemon.json       what the Pokémon is
      model.pkx          optional: its 3D model
      model-shiny.pkx    optional: its shiny model
      body.png           optional: its body sprite
      body-shiny.png     optional: its shiny body sprite
      face.png           optional: its face icon
      face-shiny.png     optional: its shiny face icon
      cry.wav            optional: its cry
    eclipse/
      pokemon.json
```

Folder names may use letters, numbers, `-` and `_`. Press **Reload** in Packs after you change a file. The launcher shows each Pokémon
it could load, and says what's wrong with any it couldn't. The launcher reads the packs again each time you play.

## Start from one of the game's Pokémon

In the **Pokédex**, choose one of the game's Pokémon, or a later generation's, and press **Make a pack**. The launcher writes it into the packs folder
as a pack of its own, `kirlia-copy/kirlia/`, and opens that folder. Its `pokemon.json` has every field the game has for that
Pokémon: its types, abilities, stats, moves, TMs and evolutions. As it is, it plays exactly as the game's own does, so change
what you want from there and press **Reload**. Until you rename it, there are two Pokémon called KIRLIA in your game.

The game's own model and sprites for that Pokémon are in `originals/` beside it: `model.pkx` (and `model-shiny.pkx` when
it has a shiny model of its own), `body.png`, `body-shiny.png`, `face.png` and `face-shiny.png`. The game doesn't read that
folder. To start your own model or sprite from one of these, move it up beside `pokemon.json`. Without its own, the
Pokémon looks just as its base does. For a later generation's Pokémon, `originals/` has the model, sprites and cry the
launcher made for it, and its `pokemon.json` names it as its base by its full name, such as `"Crabominable"`.

Delete the pack's folder if you don't want it after all.

`pack.json`:

```json
{ "name": "Moon Pack", "author": "You", "credits": "Model base by a friend; cry from another pack." }
```

`credits` names whoever else the pack owes thanks to, and the Pokédex shows it with each of the pack's Pokémon.

## pokemon.json

Every Pokémon starts as a copy of the one it's based on (`base`), and only changes what its `pokemon.json` says. A Pokémon
without a model, a cry or sprites of its own looks and sounds like its base.

```json
{
  "base": "Umbreon",
  "name": "Moonfang",
  "description": "Hunts by the light of a new moon.",
  "types": ["Dark", "Ghost"],
  "abilities": ["Levitate", "Inner Focus"],
  "stats": { "hp": 95, "attack": 85, "defense": 110, "spAttack": 60, "spDefense": 120, "speed": 95 },
  "evYield": { "spDefense": 2 },
  "catchRate": 45,
  "baseExp": 184,
  "baseFriendship": 35,
  "growthRate": "mediumFast",
  "gender": 12.5,
  "height": 1.1,
  "weight": 30.5,
  "cry": "Mightyena",
  "moves": [[1, "Tackle"], [1, "Bite"], [16, "Faint Attack"], [30, "Shadow Ball"]],
  "tms": ["TM06", "TM30", "HM05"],
  "evolutions": [{ "into": "eclipse", "level": 40 }]
}
```

| Field | What it is |
| --- | --- |
| `base` | Required. The Pokémon this one starts from, by name (`"Umbreon"`) or National Pokédex number (`197`): any from #1 to #807, or a later generation's form by its name (`"Raichu-Alola"`). See below for one from Generation 4 on. |
| `name` | Required, except for a form. Use up to 32 letters, numbers, spaces and `. : ' - ♂ ♀ é`. Battles and menus can show the full name in capitals. Saves still use ten-character nicknames. A nickname you choose takes priority. |
| `form` | Makes it a form of its base, such as `"Storm"`. Without a `name` it keeps its base's. The Pokédex lists it under its base. |
| `description` | Shown in the launcher's Pokédex. |
| `types` | One or two of the game's types. `"Fairy"` works with Gen 6 types on (Settings → Gameplay); with it off, the Pokémon is its other type, or Normal. |
| `abilities` | One or two abilities, by name or by number. A later generation's works when your settings bring it into the game (see below); without, it's its stand-in among the game's own where it has one (Tangled Feet is Keen Eye), and with none at all it keeps its base's. |
| `hiddenAbility` | A hidden ability by name or number. Enable Hidden abilities in your battle rules to use that slot. |
| `hue`, `shinyHue` | Whole degrees from −180 to 180. The shiny uses the regular rotation unless you set its own. |
| `lighting` | `"model"` keeps the model’s lighting, `"lit"` turns battle lights on and `"unlit"` turns them off. |
| `megaFrom` | A species and its new Mega Stone. See [custom Mega Evolutions](#custom-mega-evolutions). |
| `stats` | Base stats, 1 to 255: `hp`, `attack`, `defense`, `spAttack`, `spDefense`, `speed`. Leave one out to keep its base's. |
| `evYield` | Effort values it gives when defeated, 0 to 3, with the same names. |
| `catchRate`, `baseExp`, `baseFriendship` | Numbers, as in the main series. |
| `growthRate` | `mediumFast`, `erratic`, `fluctuating`, `mediumSlow`, `fast` or `slow`. |
| `gender` | How many in 100 are female (0 to 100), or `"genderless"`. |
| `height`, `weight` | In metres and kilograms. |
| `cry` | Another Pokémon whose cry it uses, when it has no `cry.wav` of its own: any of the seven generations'. |
| `moves` | The moves it learns by level, up to 20, as `[level, "Move"]`, the move by name or number. Replaces its base's list. A later generation's move works when your settings bring it into the game (see below), and is left out when they don't; with none left, it keeps its base's. |
| `tms` | The TMs and HMs it can learn, such as `"TM06"` or `"HM01"`. Replaces its base's. |
| `tmMoves` | Moves it can learn from a TM or HM in any game, by name or number: it can learn those this game's TMs and HMs teach, and the rest are let go. Replaces its base's, unless `tms` is there too. |
| `evolutions` | Up to 5, replacing its base's. Each has `into`, and one of the ways below. |
| `evolvesFrom` | Up to 5 of the game's own Pokémon, or a later generation's your settings bring, that evolve into this one. Each has `from`, the Pokémon by name or number, and one of the ways below, such as `{ "from": "Kirlia", "item": "Moon Stone" }`. That Pokémon keeps its own evolutions, and this one is added to them. |

### Pokémon, moves and abilities from Generation 4 on

A pack can start from any Pokémon of the seven generations. One from Generation 4 on starts as the launcher makes it, with
its types, stats, abilities and moves, even when its generation isn't turned on. Without a model, sprites or cry of its own,
it looks and sounds as that Pokémon does: the model the launcher made for it from your Battle Revolution disc or 3DS game,
or Substitute's doll when there's none. Evolving into one, or with one in the party, needs that Pokémon in your game: the
evolution is left out while its generation isn't turned on.

Moves and abilities from Generation 4 on are the game's only when your settings bring them in (Settings → Gameplay). A
generation's moves come with its Pokémon, its battle rules or its learnsets, and its abilities with its battle rules.
Moonblast, Play Rough and the other Fairy moves come with Gen 6 types too. Name them as the main series does, such as
`"Play Rough"`, or by their main-series number (583). A name no generation has, or a typo, still keeps the Pokémon out.

How a Pokémon evolves, for `evolutions` and `evolvesFrom`:

| Way | When it evolves |
| --- | --- |
| `"level": 30` | At that level or above. |
| `"level": 30, "gender": "male"` | At that level, as a male only (or `"female"`). |
| `"level": 20, "stats": "attack"` | At that level, with its Attack above its Defense (`"equal"`: the same; `"defense"`: Defense above), as Tyrogue does. |
| `"level": 7, "personality": 1` | At that level, for half of all personalities (`2`: the other half), as Wurmple does. |
| `"level": 20, "alongside": true` | It appears beside the Pokémon's other evolution, if there's room in the party, as Shedinja does beside Ninjask. |
| `"item": "Moon Stone"` | With that item used on it. |
| `"friendship": true` | Levelling up with high friendship. `"day"` and `"night"` never happen, as the game keeps no time of day. |
| `"trade": true` | When traded, or `"trade": "Metal Coat"` traded holding that item. |
| `"trade": true, "tradeFor": "Shelmet"` | When traded for that Pokémon only, as Karrablast does. |
| `"knowsMove": "Ancient Power"` | Levelling up while it knows that move. |
| `"withPokemon": "Remoraid"` | Levelling up with that Pokémon in the party. |
| `"beauty": 170` | Levelling up with that much Beauty, which this game has no way to raise, as Feebas. |

Moves and abilities are numbered alike in every game from Ruby and Sapphire on, so a number from another game's data
works as long as this game has the move or ability.

`into` names one of the game's Pokémon by name or number, a later generation's included, or a pack Pokémon by its folder
(`"eclipse"`) or its `name` (`"Eclipse"`), whichever pack it's in. The same pack's come first, then the game's own, then
other packs'. When two packs have a Pokémon of that name, write it as `"pack/folder"`.

Evolution items are the Sun, Moon, Fire, Thunder, Water and Leaf Stones, King's Rock, Deep Sea Tooth, Deep Sea Scale, Metal
Coat, Dragon Scale, Up-Grade, NeverMeltIce, Prism Scale, Whipped Dream and Sachet. The game has no others, so an item from
Generation 4 on evolves the Pokémon at a level instead, as the later generations' own Pokémon do: the Dusk, Dawn and Shiny
Stones, Razor Claw, Razor Fang and Ice Stone at 35, the Oval Stone at 25, the Electirizer, Magmarizer, Reaper Cloth and
Dubious Disc at 40, and the Protector at 45, whether it's used, held or traded. With Generation 4 battle rules the game has
the Electirizer, Magmarizer, Reaper Cloth, Dubious Disc and Protector, so `"trade"` with one of them is a trade holding it.

With `evolvesFrom`, give a way the Pokémon's own evolutions don't use. A Kirlia that reaches level 30 becomes Gardevoir,
so another evolution at level 30 clashes with it; a stone, a held item in a trade, or a move it has to know doesn't. A
Pokémon has room for 5 evolutions in all, its own included: when they're full, the Pokédex says which was left out.
The Pokédex shows the new evolution on that Pokémon's page too.

## Custom moves and abilities

Use the **Custom** tab or add lists to `pack.json`. One set of definitions serves the whole pack. A pack can also supply only moves or abilities. In another pack, prefix the name with its pack folder, for example `"polar-garden/Boreal Bash"`. Keep folder names and keys stable so a saved move stays attached to the right definition.

```json
{
  "name": "Polar Garden",
  "customMoves": [
    { "key": "bash", "name": "Boreal Bash", "base": 33, "power": 60, "pp": 22, "accuracy": 100, "category": 1 }
  ],
  "customAbilities": [
    { "key": "flurry", "name": "Snow Flurry", "effect": 0, "typeId": 0, "amount": 50, "description": "Normal moves gain 50% power." }
  ]
}
```

The move starts with Tackle, including its animation. In this pack a Pokémon can use `"moves": [[1, "Boreal Bash"]]` and `"abilities": ["Snow Flurry"]`. The ability increases the power of Normal moves by 50%.

- Choose a base move from 1 to 354. The editor can adjust type, target, power, accuracy, PP, priority, contact, Protect, effect chance, category (1 physical or 2 special) and the move whose effect to use. The category uses the physical/special split. For some effects, such as fixed damage, power does not determine damage.
- Ability effects 0 and 1 boost or resist a type, 2 and 3 boost physical or special attacks, and 4 and 5 resist physical or special attacks. Use a whole percentage from 1 to 200 for boosts or 1 to 90 for resistance. The first two effects need a `typeId`. Choose it by name in the editor.
- Names have room for 15 characters. Use a single line of plain text for a description, up to 120 characters for a move or 32 for an ability. The game has room for 256 custom move numbers and 20 active custom abilities. Definitions use existing effects and animations. They cannot run scripts.

## Custom Mega Evolutions

Make a pack Pokémon for the transformed appearance and stats. Under **Evolution**, choose the original Pokémon, a stone name and a price. For example, this entry in `pokemon.json` makes the pack form available to the original Bulbasaur.

```json
{
  "base": "Venusaur",
  "name": "Polarbud",
  "types": ["Grass", "Ice"],
  "megaFrom": { "from": 1, "stone": "Polarite", "price": 8700 }
}
```

With Mega Evolution enabled, give the original Pokémon this stone in **Story editor** or put it in a shop. The form uses its own model, types, ability and battle stats. The original keeps its HP. Each pack form reserves one of 48 new stone numbers. Use **Story editor → Evolve** to edit the types of a built-in Mega form.

## Models

`model.pkx` is a model in the game's own format: a Pokémon's `.pkx` file from the game's archives, the kind `pkx_*.fsys`
files hold, with its animations. The launcher's Pokédex draws it, so you can check a model there before you play. A shiny Pokémon
uses `model-shiny.pkx` if there is one. Without one, the game tints the normal model, as it does for most of its own shiny
Pokémon.

## Sprites

PNG images. Any size works, and each is scaled to the game's size:

- `body.png`: the 64×64 picture the PC shows.
- `face.png`: the 42×42 face icon the party and battle screens show, looking to the picture's right as the game's own do. The game mirrors it in the box on the left of the screen, so it always looks towards the Pokémon's name.

Transparent pixels stay transparent. A shiny Pokémon uses `body-shiny.png` and `face-shiny.png`, or the normal ones when there
aren't any.

In Pokémon XD, `body.png` is also the PC box's small icon, at its own size (up to 64×64, made smaller if bigger), standing at the
bottom of its square and bobbing as XD's own icons move. The icon uses up to 256 colours, so a picture with more loses its rarest
ones to the nearest it keeps.

## Cry

`cry.wav` is its own cry, which the game plays wherever it plays a Pokémon's cry: when it's sent out, when it faints, in its
summary. A WAV file of 16-bit or 8-bit PCM, mono or stereo (stereo is mixed to mono), at 8,000 to 48,000 Hz, and no longer than
4 seconds. It plays at its own rate, as loud as it is in the file, with the game's volume and echo as its base's cry has them.
The Pokédex's Cry button plays it too. Without one, it has its base's cry, or the one `cry` names.

## Saves

Pack Pokémon go in the 25 rows the game leaves empty first, then in rows of their own past the game's (from 1100: the
rows between are kept for later generations' Pokémon), so there's room for thousands. Each Pokémon gets a place the first time you play with it, and keeps it from then on, even after you remove its pack. The places are recorded in `pokemon-packs.json` beside your saves, and save
backups include it. Keep it with your saves: a Pokémon in a save is stored by its place.

Pokémon of a pack you've removed stay in your save but don't appear in the game until the pack is back, and while they're
hidden the game may write over them. The original game, and other copies of it, don't have your pack's Pokémon either: a save
carried there hides them the same way.

If your whole party is from a pack you've removed, as it can be when both starters were, the save still loads, but you
lose any battle at once, with no Pokémon to send out. Put the pack back and the party is there again.

Online battles play without packs, as the other player's game wouldn't have your Pokémon. Pack Pokémon in your Story party
stay home.

The randomizer chooses pack Pokémon when **Pokémon packs** is on under Randomizer, in Settings → Gameplay, and you have
at least one when the run begins. They can be chosen whichever generations are ticked, and **No legendaries** leaves out one
based on a legendary Pokémon. Keep the same packs for the whole run: the run picks from the list of every
Pokémon it may use, so adding or removing a pack changes what it chooses from then on. Someone you share the seed with
needs the same packs to get the same run.
