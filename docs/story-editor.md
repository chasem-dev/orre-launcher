# Story editor

Choose Colosseum or XD on **Play**, then open **Story editor**. You need your own US disc image. Update the game on Play before trying a new feature. Each game has its own versions.

## Start a story

1. Pick **The disc as it is** and change a Pokémon to start a version. Give it a name. The editor saves changes as you work. **New** starts from the disc, and **Duplicate** copies the version on screen.
2. Choose **Starters** to set the starting party for a new game. Try changing a level, then filling in the moves it would know at that level. This page also covers Duking’s gift and the Mt. Battle challenge in Colosseum, plus Hordel’s and Duking’s trades in XD. An existing party stays as it is.
3. Turn on **Play with this version** for the story you want to use. You can keep up to 50 versions of each game. Export a copy before deleting one.
4. Choose **Your run** to inspect the teams from a save you have opened in the game. Use **Edit a copy** to start a version from the recorded teams. Some areas use disc teams until the game has recorded their decks. Check the note above the teams.

A changed slot takes precedence over your run’s randomizer and Difficulty choices. Unedited slots still follow those settings. Start a new save to see changes to one-time events such as choosing a starter or meeting a Shadow Pokémon you already snagged.

## Build and test battles

- Under **Places**, search by trainer, class or Pokémon. Select a team member to edit it. Use the move and item searches to narrow long lists. Advanced choices include maximum IVs and Hidden Power. Changing Hidden Power can change several IVs.
- **Copy** a Pokémon or a team to reuse it. **Apply to all battles** shows which rematches will change. Keep copied levels or scale from each battle’s original levels, optionally evolving Pokémon and rebuilding moves. Existing Shadow slots stay attached to their encounters.
- **Randomize trainers** can change teams, battle models or both for one room, one area, selected areas or the whole story. A seed repeats a roll with the same starting teams, packs and choices. Team size can vary from one to six while preserving Shadow slots. Held item rolls favor matching stones, crystals and species items. **Undo batch** is available until the next edit.
- **Pokémon** counts battle appearances and Shadows. Filter by type and open a matching encounter. **Presets** lets you edit Battle Now or Quick Battle teams, Colosseum and Mt. Battle lineups, and save up to 64 teams in a version. Courses that share a team on disc still share that team.
- **Test battle** faces this opponent with a mirror team, another trainer or your saved party. The game opens a local practice battle without a memory card. Both sides need at least two Pokémon for doubles. Saved Eggs, Shadows and unavailable species sit out. Opposing Shadows use their regular moves. Random IVs use 15 and a random nature uses Hardy. Practice does not replay story scenes or award progress.

## Characters and dialogue

Under **Places**, expand **Trainer name and appearance** to change a trainer’s name or battle model. Names that share a message change together. Open the color preview to adjust one texture at a time. Other trainers using those textures share the new colors.

Under **NPCs**, select **Battle trainers** to search for a trainer by name or model number and play their battle animations. **Edit battle colors** lets you recolor the model while keeping its original textures on disc.

Choose **Field** for the models that walk around town. Search by role or name, such as Gonzap or Miror B. Choose a replacement to compare both models in motion. A replacement applies everywhere that model appears. **Shuffle NPCs** exchanges the compatible roles as a group. The editor checks that both models have the same animation slots. Gestures can vary in a scene. The player, vehicles, props and special cutscene models are excluded.

To use a character of your own, import a rigged GLB under **Customize**, then choose its name under **Appearance** in the Field or Battle trainers gallery. The editor maps the original character’s animations to your model. Check a few motions first. Very different proportions can affect gestures and how props fit. Characters using the same model share this choice. Choose **Disc model** to restore the original. These imports stay local to your installation. A shared story or exported disc image leaves them out. If you remove an import, the game uses the original model.

Use **Dialogue** to search field messages by text, area or number. Keep numbered markers such as `[1]` in order. They stand for the game’s control codes. The editor warns you if a line cannot be saved. **Battle quotes** on a trainer’s card cover the opening, victory and defeat lines. The game still chooses when to play each event.

## Shadow Pokémon

- Change catch rate, Heart Gauge or scent strength in **Shadows**. A higher catch rate makes snagging easier. A larger gauge takes longer to open. Colosseum stores gauge sizes in hundreds. A change to a story Shadow follows it across battles.
- **Swap Pokémon** exchanges two original Shadows while keeping each encounter’s level and gauge. Edit an added Shadow here, or mark a Pokémon as a Shadow on a trainer’s team in **Places**. Use **After snag** to choose a replacement for a later fight.
- **Place extra Shadows** previews placements before you apply them. It uses first story encounters after the first snag, skipping spectators and rematches. Avoid duplicates by species or evolution family, or allow repeats. The preview can be smaller than your target when there are too few eligible teams.
- In XD, Hordel gives his Shadow Pokémon at level 25 by default. If you replace Togepi before receiving it, Hordel’s trade looks for that particular Pokémon after purification, even if it evolves. XD-001 still needs to be Lugia for the Purification Chamber.
- Colosseum has room for 206 added Shadows. Its Snag List displays the first 48 additions. XD has room for 44. Keep your version and the same pack folders with your save. Changing placements mid-story can associate an existing snag record with a different Pokémon.

## Moves, growth and rewards

**Moves** changes a move for every Pokémon using it. You can adjust power, accuracy, PP, priority, target and other battle properties, borrow another move’s effect or remove recoil. Physical and special overrides use the corresponding split in battle rules. Some effects have their own damage calculation.

**Evolve** changes experience curves and evolution conditions, including branches into an enabled pack. You can also edit a built-in Mega form’s types. For example, turn on Fairy type and give Mega Absol a second type of Fairy. Use **Packs** to make a [new Mega form and stone](pokemon-packs.md#custom-mega-evolutions). On a trainer’s Pokémon, equip a matching Mega Stone or Z-Crystal. Set Mega Evolution to happen immediately, below an HP threshold, with a super-effective move available, or never.

Under **Chests**, **Extra key item** replaces the contents of an ordinary box with a single key item. Each key gets at most one extra copy. The original key locations and event flags stay in place. Getting a key early can skip events or block progress, so use a separate save.

Under **Shops** or **Chests**, place Bottle Caps for Hyper Training. Use a Bottle Cap from the Bag to train one stat, or a Gold Bottle Cap to train all eligible stats. Trained stats count as having an IV of 31. Hidden Power still uses the original IVs.

## Share a version or pack

Open **Rules** to choose the settings that travel with the story. For example, set **Battle EXP** to 0.6× and **Prize money** to 3×. **Required** applies during solo play with this version. **Recommended** lets the player opt in. **Player choice** leaves the setting out. A player’s decision to accept recommendations stays local. These rules leave general settings alone. A randomizer seed applies to new games. Online battles and co-op do not use the version.

**Export** saves a story file. **Import** or dropping a file onto the editor adds a separate version. Share any [required packs](pokemon-packs.md) separately. Keep their folder names and definition keys intact. Missing pack references can be restored when you install or re-enable the pack.

To share with friends, open **Library** in Story editor or **Shared library** in Packs. Choose the same network or synced folder on each computer. **Publish** writes a copy and description into the `Orre library` subfolder. Anyone with access to that folder can browse, search, rate and install copies. Publishing requires write access. The launcher never sends your save or disc image to the folder.

## Make a personal disc copy

**Disc copy** checks the selected version against your US image and shows what fits. Choose a new destination with room for a full copy. The launcher checks the changed ranges and leaves the original in place.

Original tables can hold edits such as compatible trainer teams, shops, moves, evolutions and items. The copy skips changes that need more rows, unsupported Pokémon or items, pack files or features of the PC port. Review the list before continuing. A randomizer seed alone does not change the disc. Use **Edit a copy** on **Your run** first to include its recorded teams. Share the exported edits file with other players and keep the disc copy for personal use.
