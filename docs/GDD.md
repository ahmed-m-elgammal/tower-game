# Sumi Warden — Game Design Document

_Working title · v1.0 · A tower-defense roguelike where the factory is the battlefield, the deck is the toolbox, and you are the brush._

## 1. Vision and Unique Selling Proposition

**Pitch.** You are a wandering calligrapher-warrior who paints a defense onto a scroll. Ink flows through channels you lay, feeds the glyph-towers seated along them, and pays for the cards in your hand, while you fight in the middle of it all, because nothing you build reaches its potential unless you conduct it. The enemy is the Bleed: wet, hungry ink that hunts anything damp, which means it hunts your factory.

**What makes it different**

- **The factory is the defense geometry.** Towers sit _on_ the ink channels and are fed in sequence. Their order transforms the ink (the Five Phases production cycle), so a layout is a small program, not a pile of turrets.
- **Enemies chase wetness, not a lane.** Channels, vats, charged glyphs and decoys are all “wet.” Your supply line is your lifeline and your bait at once. There is no fixed path to solve.
- **The hero is the catalyst.** Elemental reactions need two elements layered on one enemy. The brush primes and finishes them, and every finish cycles your deck.
- **Every run is a painting.** A run ends as a unique ink scroll (the final map state, replayed as brushwork) that players keep and share.
- **A readable ink-art look.** Five tones of black ink, five element hues, warm paper. Built in three.js with custom non-photorealistic shaders. Readability is a design constraint from day one.

**Targets.** PC (Steam) and web first, mobile second. Standard run 40–55 minutes; “Short Scroll” run 25 minutes. Premium, one purchase.

## 2. Genre Brainstorm and Selection

Each candidate uses all four genres but gives them a different spine. Scores are 1–10 for synergy / decision density / replayability / readability / production risk (lower risk is better).

**A. Cards-as-towers.** The hand places towers, the factory is a mana income, the hero casts spells. _5 / 6 / 7 / 8 / 3 (safe)._ Familiar and readable, but the factory is a bolted-on income meter and the hero is a cursor with a health bar. Placement tends to collapse into “best choke point.”

**B. Factorio with turrets.** Belts of ammo feed turrets, the hero is an engineer, cards are run upgrades. _6 / 7 / 6 / 5 / 6._ Real factory depth, but defense reduces to “keep ammo flowing.” Passive once built; cards are just relics.

**C. Hero arena with summons.** The hero dominates, towers are summons, cards are abilities, the factory is passive income. _5 / 7 / 7 / 8 / 3._ Great moment-to-moment, but tower defense and factory become garnish. Violates the “no bolted-on genres” rule.

**D. Flow-fed glyph defense.** Towers sit inline on a flowing resource; position in the chain transforms it; enemies hunt the flow; the hero primes elemental reactions; the deck supplies glyphs, modifiers and the hero’s element; the hand cycles through reactions and factory surplus. _9 / 9 / 9 / 7 / 6._

**E. Fluid territory war.** Your ink and the enemy’s Bleed fight for paper as a fluid simulation; cards terraform; the hero paints; the factory pumps. _8 / 6 / 8 / 3 / 9 (risky)._ Gorgeous but opaque, hard to read at a glance, and nearly impossible to balance.

**Selection: D**, borrowing the best idea of E (enemies drawn to wetness, replacing lane pathing) and of C (the hero as the thing that _activates_ everything). D wins because every genre both consumes and produces something the others need (§5), and because the Five Phases give it one learnable grammar (§6). E’s fluid look survives as a visual layer only, never as gameplay authority (§16).

## 3. Design Pillars and Rule Compliance

**Pillars**

1. **One substance.** Everything is ink: buildings, cards, ammo, the hero’s attacks.
2. **One grammar.** The Five Phases govern production (what feeds what) and combat (what overcomes what).
3. **The hero conducts.** The best build still needs a player in the middle of it.
4. **Space is composition.** Position matters through flow, appetite and breathing room, not through a single choke point.
5. **A run is a painting.**

**How the seven rules are met**

1. _No solved strategies._ Maps offer different subsets of pigments, elevations and depleting veins. Enemies path by appetite, not lanes. Crowded glyphs perform worse (Breath, §7.6). Each faction punishes a different over-commitment. The final boss reads your build.
2. _No passive play._ Marks, Presence and Flourish draws come only from the hero. Leaks, drained channels and censored cards demand responses. Surges can be called early for rewards.
3. _No inflated stats._ Enemy base stats never scale across a run. Difficulty comes from enemy count, number of Wells, approach patterns, behaviors, counter-tags and Pressure rules.
4. _No repetition._ Procedural maps with rulesets, a grammar-based Surge Director, five factions, five launch biomes (four more planned), a boss pool, Omens, four heroes.
5. _Fair business._ Premium purchase plus cosmetics and expansions (§17). No timers, no energy, no grind. Unlocks come from Mastery Challenges, not currency.
6. _No bolt-ons._ §5 lists what each genre gives and takes. Remove one and two others break.
7. _No empty micromanagement._ Stencils (saved layouts), Apprentice cranes (auto-build), Plan Pause, simple machine rules, no unit orders, no hand-feeding.

**The quality metric is Decision Density.** Target 6–10 meaningful decisions per minute (where / what / when). Playtests tag inputs as _decision_, _execution_ or _idle_. Idle time (no valid decision available for 10+ seconds) must stay under 10% of a Surge.

## 4. Core Loop

**Second to second: Fight.** Move, dash, stroke. Strokes apply your current Tint (element) and, on the third hit, a Mark. Play Dip cards to change Tint and Techniques to blast or reposition. Patch leaks, toggle sluices, drop Lures.

**Minute to minute: Plumb.** Read the Forecast. Extend channels to new sources, build Grinders, seat glyphs, decide what to leave dry. Spend surplus at the Card Press. Rewire after each Surge.

**Panel to panel: Compose.** Pick the next Panel from a scouting report, draft a card, prune the deck, take a Seal, spend Gold Leaf.

**Sample 90 seconds (mid-run)**

1. Forecast, 20 s out: _Pincer._ Erasers from the north Well, Blots from the east. Erasers hunt glyphs. Blots hunt the wettest thing, currently your east Vat.
2. You drop a Dew Lure in the southern reeds. The Blot flow bends south into slow terrain, right past your Cinnabar Mortar.
3. You play _Dip: Vermilion_ and stroke the lead Blots (Scorched). Your Rain Cloud drenches them: Water overcomes Fire, Steam bursts. The reaction lands on a Marked target, so _Flourish_ draws you a card.
4. North: Erasers reach the first glyph. You dash, Mark the lead one, and your Needle Pin (which prefers Marked targets) drops it.
5. A Thirst Moth bites a channel. The leak puddle starts luring Blots. You patch it (hold E, 1 s) while the Card Press, fed by overflow, converts surplus into another draw.
6. The draw is _Hand (扌)_. You attach it to the Mortar so you can carry it north before the next Surge.

## 5. How the Four Genres Depend on Each Other

- **Factory → Tower defense:** drops feed glyphs; chain order creates fire-rate and ink savings; a broken line starves everything downstream.
- **Factory → Deckbuilder:** Vat stock pays card costs by hue; the Card Press turns surplus into draws; a map’s pigment subset decides which cards are playable. Drafting and route choice are therefore linked, because the scouting report lists each Panel’s hues.
- **Deckbuilder → Tower defense:** Glyph and Radical cards define every tower and its modifiers.
- **Deckbuilder → Hero:** Dip cards set the brush’s element; Techniques are the hero’s active abilities.
- **Hero → Deckbuilder:** reactions on Marked enemies draw cards (Flourish).
- **Hero → Tower defense:** Marks focus fire (+25%); Presence (+15% fire rate nearby); the Hand radical lets the hero relocate glyphs.
- **Hero → Factory:** patching, sluice toggling, Lures, Stencil placement, Apprentice priorities.
- **Enemies → Factory:** they hunt wetness; leaks and Moths cut throughput.
- **Enemies → Deckbuilder:** Censors lock cards; Smudge curses clog the deck.
- **Roguelike → everything:** route, drafting, Seals and boons rewrite the rules every Panel.

## 6. The Five Phases: One Grammar

The same five elements drive the factory and combat. Players learn one diagram, the **Wheel**, permanently on the HUD.

- **Elements, hues, notes.** Water is black sumi (note A). Wood is malachite green (E). Fire is cinnabar vermilion (G). Earth is ochre (C). Metal is shell white, rendered pearl-gold (D). These are the five notes of the traditional Chinese pentatonic scale, which the audio system uses (§16).
- **Generation (outer ring): factory logic.** Wood → Fire → Earth → Metal → Water → Wood. A glyph that eats its own hue can _exhale_ the next hue downstream.
- **Overcoming (inner star): combat logic.** Earth overcomes Water, Water overcomes Fire, Fire overcomes Metal, Metal overcomes Wood, Wood overcomes Earth. Every element’s hit leaves a _status_; the overcomer consumes it and triggers a _reaction_ (§10).

Mono-element builds are legal and simple, but reactions need two elements and chains need layout work. Players choose how much of the Wheel to use, and the game pays more for using more of it.

## 7. Factory Systems

### 7.1 Substances

- **Water** comes from Spring tiles (infinite). Thirst enemies and Drought Omens can Parch it.
- **Pigments** are raw materials from the map. _Soot_ comes from burning Pine Grove tiles in a Kiln (each tile yields about 120 units, then turns to ash). _Cinnabar, Malachite, Ochre_ and _Gofun_ are mined from Veins by a Quarry (300–900 units per vein). Each Panel offers three or four of the five, and the scouting report says which.
- **Drops** are the common unit. A **Grinder** takes one Water drop and one pigment drop and outputs one ink drop of that pigment’s hue (1 s). Black = Water + Soot. Ink is the only thing glyphs, Vats and cards accept.
- **Building costs** are paid in Black drops from Vats (“painting it into being”): Channel 1 per tile, Kiln 6, Quarry 8, Grinder 8, Vat 12, Sluice 3, Splitter 4, Filter 4, Dew Lure 2.

### 7.2 Network rules

- Channels are laid by dragging, one tile at a time. Drops travel 4 tiles/s. A basic channel carries 3 drops/s (6 with the Conduit upgrade).
- Mixed hues share a line. Glyphs and Vats take what they want; the rest passes.
- **Back-pressure:** if the line end is full, drops queue and upstream machines stall. Nothing spills unless something is damaged.
- A destroyed or Flooded tile leaks. A Puddle forms and acts as a lure until patched.
- **Splitter:** divides evenly across connected outputs (no sliders). **Filter:** passes one hue straight and the rest sideways. **Sluice:** open/closed, toggled by the hero.

### 7.3 Seats: how glyphs eat the flow (“Sip & Shift”)

- A glyph is placed _inline_ on a channel tile, its Seat. Drops pass through it in line order.
- **Sip.** Each drop of the glyph’s own hue gives +2 Charge (cap 6, max 2 drops/s). One shot costs 1 Charge. Other hues pass through untouched.
- **Shift.** For every drop it sips, the glyph exhales 0.4 drops of the next hue in the generation cycle downstream. A Wood glyph upstream of a Fire glyph is also a partial supplier of Fire ink.
- **Harmony.** Three or more consecutive glyphs on one line in generation order fire 15% faster. **Perfect Cycle:** a closed loop of the five elements in order fires 30% faster and Shifts 0.6. Yield never reaches 1.0, so a ring stretches supply but never creates it.
- **Upstream-first.** Whoever is first on the line eats first. Order is a decision, and so is leaving a glyph hungry.

### 7.4 Vats and stock

A Vat stores 40 drops per hue at a line’s end. Cards and construction spend from total Vat stock. A destroyed Vat loses its contents (and leaks them as a lure). Vats are the Splash faction’s favorite target, so where you put them is a decision. The Inkstone is a free starter Vat holding 40 Black and a spring trickle.

### 7.5 The Card Press

Unlocked mid-run. Placed inline at a line end, it converts any 10 surplus drops into one extra card draw. Surplus gets a use, the deck cycles faster, and lines stop backing up.

### 7.6 Breath (negative space)

Each glyph counts empty tiles within 3 tiles. Under 30% empty: _Crowded_, −15% fire rate. Over 70% empty: _Open_, +15% range. The Roof radical ignores Crowded. This ends turret clumps without banning adjacency: Harmony wants neighbors, Breath wants space. Layout becomes composition.

### 7.7 Terrain, elevation, scarcity

- Tiles have three elevation tiers. Channels run downhill free (+25% speed), flat at normal speed, and need a Pump (Machine card) to climb.
- Veins and groves deplete. Total supply on a map is 1.4–1.8× what a baseline defense consumes, so you must expand, recycle through chains, or economize. Supply is a strategic choice, not a ceiling.
- Rivers need Aqueduct spans. Reeds slow enemies and construction. Mist hides tiles until revealed.

### 7.8 Anti-micromanagement tools

- **Stencils:** save any connected layout (up to 24 tiles, machines and glyph _slots_) and stamp it as one ghost anywhere.
- **Apprentices:** two paper cranes build queued ghosts (2 tiles/s) whenever ink allows. They flee enemies and can be reprioritized with a tap.
- **Plan Pause:** hold Space for 10% speed while placing ghosts. Disabled at Pressure 9+.
- Nobody is ever asked to hand-feed a machine, route individual drops or give unit orders.

## 8. The Hero: The Brush

**Role.** Glyphs do the sustained work. The hero decides _what they work on_ and _what reacts_.

### 8.1 Core kit (all heroes)

- **Stroke** (primary attack): 3-hit chain. Every hit applies the Tint status. The third hit applies a Mark.
- **Tint:** the brush’s element. Defaults to the hero’s native element; **Dip** cards set it for 10 s. Tint is what makes the hero a player on the Wheel.
- **Mark:** the target takes +25% from glyphs, and glyphs in range retarget it first. Maximum 3 Marks, 5 s each.
- **Flourish:** a reaction landing on a Marked enemy draws 1 card (at most once per 2 s).
- **Presence:** glyphs within 4 tiles of the hero fire 15% faster, shown as a faint halo on the paper. It pulls the hero toward the action without scripting it.
- **Dash (Flying White):** 4 tiles, 2 charges, 3 s recharge. Leaves a pale trail that slows enemies crossing it by 30% for 2 s.
- **Interact (E):** hold 1 s to patch a leak; tap to toggle a Sluice; hold 3 s on a glyph to Erase it (returns the card to hand with 60% ink refund); hold 1.5 s on a Hand-radical glyph to lift or set it.
- **Heart (HP):** 100, no in-combat regeneration. At 0 the hero _Faints_ for 10 s, discards the hand and shuffles a Smudge into the deck. Fainting doesn’t end the run. A Panel is lost only when the **Inkstone’s Integrity** (20) reaches 0; each enemy reaching its rim drains 1 (elites 3).

### 8.2 Heroes at launch

1. **The Calligrapher** (dry brush). Fast, precise, Mark-heavy. Native Water/Metal. Third stroke is a piercing thrust. Dash leaves a long, strong slow line. Passive _Steady Hand_: Marks last 8 s and the third stroke Marks two targets in line. Playstyle: sniper-duelist feeding Metal glyphs.
2. **The Splasher** (haboku, splashed ink). Strokes are lobbed blobs with 1.5-tile splash; hold to charge a wide splat. Native Water/Fire. Passive _Wet-on-Wet_: every reaction leaves a puddle that hastens the next status. Playstyle: area priming and reaction machine; fragile.
3. **The Sealcutter** (chisel and stamp). Heavy short-range melee. Native Earth/Wood. Signature _Stamp_ places a 6 s zone of the Tint’s status (12 s cooldown). Passive _Quick Hands_: builds 50% faster, Stencils hold +8 tiles. Playstyle: builder-bruiser, terrain control.
4. **The Crane Caller** (origami). Up to three paper cranes auto-attack Marked enemies and can ferry 1 drop to a starving glyph (emergency +3 Charge). Native Wood/Metal. Passive _Folded Hand_: Apprentices build twice as fast; a hand card can be folded into a Crane for 15 s. Playstyle: logistics and support; weakest personal damage.

Each hero ships with a 12-card starter deck, ten hero-exclusive Techniques in the reward pool, and ten Mastery Challenges.

## 9. The Deck: Cards, Hand and Cycle

### 9.1 The cycle

- **Deck size.** 12 at the start, typically 20–28 at the end. Pruning is rewarded because the cycle gets faster and key cards return sooner.
- **Hand size.** 5 (4 at Pressure 4+).
- **Draw.** One card every 7 s while below hand size. During Calm (between Surges) the hand refills instantly (the _Study_). Flourish and the Card Press add draws.
- **Play.** Press the slot number or swipe the slip up. The cost is paid in drops, by hue, from Vat stock. Played cards go to the discard pile.
- **Rewash.** When the draw pile is empty the discard pile reshuffles after a 4 s pause with no draws. Deck size is a real trade-off: a small deck is consistent, a big one is varied.
- **Fold.** Discard one card to draw one (12 s cooldown). A cheap tool against a dead hand.
- **Glyph cards are a ledger.** A placed glyph’s card goes to discard. If the glyph is later _destroyed_, that card is gone for the Panel. If the hero _Erases_ it, the card returns to hand with a 60% ink refund. Losing a glyph hurts, and relocating one is always possible.
- **Smudge** (curse): unplayable, takes a hand slot. Wipe it for 1 Black drop to destroy it. **Redaction** (Censor effect): locks a card for 8 s or until the Censor dies.

### 9.2 Card types (launch counts)

1. **Glyph (15).** Places a tower on a channel tile (§10.3).
2. **Radical (12).** Attaches to a glyph with a free socket (each glyph has two) for the rest of the Panel. Eight core radicals plus four _Tincture_ radicals (氵, 灬, 艹, 金) that make a glyph also apply a second element’s status, so a single glyph can prime for a neighbor’s reaction.
3. **Dip (5).** Cost 1–2 of the matching hue. Sets Tint for 10 s plus a small effect: Black slows the next three strokes’ targets, Green roots the next target, Vermilion ignites a short trail, Ochre grants a 30-point shield, White refunds a Dash charge. The Dip is the bridge from factory hue to hero damage type.
4. **Technique (about 60).** The hero’s actives: 20 shared plus ten per hero. Instant, line, zone or movement effects, costing 1–4 drops.
5. **Machine (12).** Rare factory parts: Pump, Aqueduct Span, Card Press, Moon Vat (+80 capacity), Twin Grinder (two outputs), Conduit, Covered Channel (Moth-proof), Watchtower (reveals exact Surge counts), Apprentice Hut, Weir (safe overflow), and more. Playing one adds that machine to the Toolbox for the rest of the Panel. Machine cards are _Innate_ (always in the opening hand), so infrastructure never depends on a lucky draw.

The always-available **Toolbox** holds Channel, Kiln, Quarry, Grinder, Vat, Sluice, Splitter, Filter, Dew Lure. The factory is never locked behind RNG; cards deepen it.

### 9.3 Core radicals

- **Roof 宀 (Shelter).** Cannot be targeted by Erasers; ignores Crowded; −10% fire rate.
- **Hand 扌 (Portable).** Lift and set the glyph in 1.5 s (10 s cooldown). Mobile defense: the main anti-solved-placement tool.
- **Eye 目 (Watcher).** Its shots Mark (one per 4 s).
- **Mouth 口 (Call).** The glyph emits Wetness; wetness-hunters prefer it ×2. A built-in lure with glyph HP (80).
- **Heart 心 (Echo).** Every 4th shot repeats free.
- **Gate 門 (Valve).** The glyph also acts as a Sluice or hue Filter.
- **Thread 糸 (Link).** Link two glyphs within 6 tiles: they share Charge and Marks.
- **Blade 刀 (Edge).** Shots ignore 30% armor and deal +25% to enemies under 30% HP.

### 9.4 Upgrades and pruning

- **Re-ink** (Teahouse or Workshop): every card has one upgraded form that changes behavior, not just numbers. Glyphs have two branches to pick from. Example: Cinnabar Mortar → _Twin Mortar_ (two arcs, narrower splash) or _Cluster Mortar_ (shell splits into three small blasts).
- **Burn** (Teahouse): permanently remove a card. First removal is free; later ones cost Gold Leaf.

### 9.5 Example starter deck (Calligrapher, 12 cards)

2× Dip: Black, 2× Dip: White, Needle Pin, Still Pond, Rain Cloud, 2× Dry Brush, Flying White, Radical: Eye. Enough to survive Panel 1 with one clear identity (Mark and snipe) and obvious holes (no Fire, no Wood) that drafting then fills.

## 10. Combat: Statuses, Reactions and the Glyph Roster

### 10.1 Statuses and reactions

Each element’s hit applies a status (4 s; refreshing; max 2 per enemy): Water → _Soaked_ (−25% speed), Wood → _Rooted_ (−40% speed), Fire → _Scorched_ (burn 3 dmg/s), Earth → _Silted_ (−20% speed, +10% damage taken), Metal → _Brittle_ (−25% armor, +10% damage taken). An overcomer hit consumes the status and triggers a reaction (3 s cooldown per enemy):

- **Mire** (Earth on Soaked): the target and enemies within 1.5 tiles move at −60% for 3 s; a mud pool lingers 4 s.
- **Steam** (Water on Scorched): 40 area damage (radius 2) and 2 s blind. Blind enemies lose their appetite target and wander.
- **Overgrowth** (Wood on Silted): roots all enemies within 2 tiles for 2 s; a Sapling blocker grows where the target dies.
- **Melt** (Fire on Brittle): strips all armor and adds +50% damage taken for 4 s; 25 damage.
- **Prune** (Metal on Rooted): 60 damage; executes non-elites under 25% HP.

The design intent: a two-element build is roughly 25% stronger than a one-element build with the same ink, in exchange for more layout work and a second hue supply.

### 10.2 Counter-tags

Enemies carry at most one tag; the Forecast shows it.

- **Plated:** −30% damage taken until Brittle or Melted.
- **Pale:** cannot be Soaked; +30% damage from Fire.
- **Dry:** +50% damage while Soaked.
- **Slick:** immune to Rooted until Silted.

### 10.3 Glyph roster (15)

Glyphs have 80 HP unless noted. Costs are drops of the glyph’s own hue. Each glyph has a fixed targeting personality, with no priority menus, and Marks override it.

**Water (Soaked)**

- **Still Pond 池** (4): slow aura 30% (range 3.5); stores 12 extra drops, so it doubles as a mini-Vat. Control and storage.
- **Rain Cloud 雨** (5): lobbed drizzle, range 8, radius 2, light damage that Soaks clusters. The priming tool for Earth reactions.
- **Tide Gate 潮** (6): every 4 s shoves enemies 2 tiles back along their path. Buys time and compresses groups; heavies resist.

**Wood (Rooted)**

- **Bamboo Lancer 竹** (4): 1.6 shots/s of piercing line shots (8 damage); roots on every 4th shot. Swarm lines.
- **Wisteria Snare 藤** (5): fires a vine at the highest-HP enemy in range; Roots 2.5 s (12 s cooldown). Lock-down.
- **Grove 林** (6): plants up to three Saplings nearby (40 HP blockers that emit Wetness) and regrows them from Green. Terrain control.

**Fire (Scorched)**

- **Cinnabar Mortar 朱** (5): arcing shell, range 9, radius 1.5, 18 damage, 0.5 shots/s. Area damage.
- **Ember Lantern 燈** (4): short beam (range 4) that ramps on one target to ×3 over 3 s. Single-target and elites.
- **Firecracker String 爆** (5): a chain of small blasts that jumps between enemies within 2.5 tiles (up to 6 targets, 6 damage each). Anti-swarm.

**Earth (Silted)**

- **Stone Guardian 石** (5): 220 HP body that Taunts enemies within 3 tiles that attack structures; melee swipe. Blocker and anchor.
- **Loam Sling 土** (4): heavy lobbed stone, range 7, 20 damage. Slows and enables Overgrowth and Mire.
- **Terrace 段** (6): raises a 3×3 area by one elevation tier over 3 s (gravity-fed lines, +15% range for glyphs on it, slower enemy climb). Terraforming that rewrites the factory.

**Metal (Brittle)**

- **Needle Pin 針** (5): range 11, 40 damage every 1.8 s; prefers Marked and high-HP. Elite killer.
- **Chime Bell 鐘** (5): every 5 s pulses Brittle on everything within 4 tiles and interrupts Censor stamps. Debuffer and interrupter; plays its note.
- **Mirror 鏡** (6): does not shoot. Friendly projectiles passing within 1.5 tiles split into two at ±25°, each at 60% damage. A skill-placement multiplier.

## 11. Enemies, the Surge Director and Bosses

### 11.1 Appetite: how enemies choose

Every enemy has an **Appetite**, the thing it hunts. Each Appetite has its own flow field (Dijkstra on the grid, throttled to 4 Hz on structural change). A target’s score is _value − 0.5 × path cost_; enemies re-evaluate every 1.5 s with 15% hysteresis so they do not flip-flop. Terrain (reeds, slopes), Guardian Taunts and blocked tiles feed path cost. Wetness is a number: channels, Vats, charged glyphs, Puddles, Lures and Mouth-radical glyphs all emit it. Because the player shapes it, the player steers the waves without walls.

### 11.2 Factions

**Blots (the Bleed proper).** Appetite: wetness. Wet black-indigo blobs.

- _Drip_ (HP 8, fast, Threat 1), _Smudge_ (HP 24, leaves Puddles that lure others, T3), _Pool_ (HP 80, splits into three Drips, T6), elite _Spill_ (HP 320, drinks from leaks to heal, T25).
- Counters: Fire evaporates Puddles; dry the area with Sluices; Lures.

**Erasers (the Pale).** Appetite: glyphs, nearest first, weighted by Charge. Rendered as hollow outlines through which the paper shows. Pale tag.

- _Gnaw_ (HP 30, erodes 12 HP/s, T4), _Scrape_ (HP 36, ranged 5 tiles, drains 1 Charge/s, T5), elite _Rubber_ (HP 300, leaves Blank Zones where nothing can be built for 20 s, T25).
- Counters: Stone Guardian Taunt, Roof radical, Fire, spacing.

**Thirst (the Dry Brush).** Appetite: Water (springs, water drops in lines). Gray bristled creatures. Dry tag.

- _Moth_ (HP 14, flies over obstacles, perches on channels and drains 1 drop/s, T3), _Bristle_ (HP 45, fast, leaves Parch zones that halve flow, T5), elite _Drought Strider_ (HP 350, a moving Parch front, T25).
- Counters: Soaked (Dry takes +50%), Covered Channels, flyer-capable glyphs (Lancer, Needle).

**Splash (the Flood).** Appetite: Vats, then the Inkstone. Deep blue-black heavies.

- _Plop_ (HP 60, bursts into a Flood puddle that stalls channels for 6 s, T4), _Breaker_ (HP 220, slow, lobs at structures from 6 tiles, T10), elite _Tide Caller_ (HP 380, spawns a Plop every 6 s, T28).
- Counters: Earth Mire, range, decoy Vats, Sluices that drain a threatened Vat line.

**Censors (the Seal-Bearers).** Appetite: the hero, then the Hand. Black with a white stamp bar.

- _Clerk_ (HP 40, Redacts a card every 10 s from 7 tiles, T4), _Inspector_ (HP 90, Plated, Forbids a glyph for 6 s, T8), elite _Magistrate_ (HP 400, three stamps at once; a Decree locks a whole hue for 10 s, T30).
- Counters: Chime Bell interrupts, Wash Technique, the Calligrapher’s Marks, forcing the hero to engage.

Stats are constant across the run. A Drip in Panel 5 has the same 8 HP as in Panel 1. What changes is how many arrive, from where, with what companions, and with what tags.

### 11.3 The Surge Director (procedural waves)

- At generation each Panel rolls a **Surge deck** of 5–7 Surges from its two factions and Omen set. The next two Surges are shown in the **Forecast**, with faction icons, Wells used, Approach Pattern and tag.
- **Approach Patterns:** _Trickle_ (steady stream), _Wall_ (heavy front, flankers behind), _Pincer_ (two Wells at once), _Decoy Run_ (fast units bait one Appetite while heavies arrive on another), _Burrow_ (enemies emerge from neglected Puddles or Mist inside the map).
- **Budget:** Surge Threat = Base(tier) × (1 + 0.12 × Surge index), with Base 70 / 100 / 135 / 175 / 220 for tiers 1–5. Roles fill it as Swarm 35–50%, Body 20–30%, Disruptor 15–25%, Elite 0–25%. Hard cap 220 live enemies.
- **Adaptive but telegraphed:** if one element dealt over 55% of last Surge’s damage, the next Surge’s draw weights shift +15% toward counter-tags for it, shown in the Forecast. The game nudges, never ambushes.
- **Call Early:** pressing the Tide starts the next Surge now. Reward: +1 draw per 10 s skipped (max 3) and +2 Gold Leaf. Aggression pays.
- **Omens** (one per Surge): _Heavy Dew_ (wetness appetite ×1.5), _Gale_ (projectiles drift), _Fog_ (Mist doubles), _Dry Spell_ (Spring output −30%), _Blank Wind_ (Erasers move faster), _Quiet Hour_ (no Censors, double Wells).

### 11.4 Bosses

Each boss changes the rules of the Panel and cannot be beaten by the same setup that beat the last Panel. Panels 2 and 4 draw from a boss pool; Panel 5 has the final boss.

- **The Mother Pool** (Blots). Spawns Pools from her rim. Her heart is exposed only when her Wetness is drained, so close Sluices, move the lures and lead her onto a decoy.
- **The Drought Dragon** (Thirst). A water clock: every minute another Spring dries up. Survive on Vat stock, then flood the dragon with a Vat release (Tide Gate or Flood Gate).
- **The Tide Serpent** (Splash). Sweeps telegraphed flood lines across the Panel. Earth Terraces redirect water; the heart is only reachable when it surfaces after a sweep.
- **The Great Eraser** (Erasers). Telegraphed 5-tile bands sweep the paper, erasing everything in them. Erase your glyphs ahead of the sweep for a full refund, or lift Hand-radical glyphs. Breath-friendly layouts have natural safe lanes.
- **The Magistrate** (Censors). Hunts the hero; stamps multiple Redactions and Forbidden Seals. The fight is a duel: break the stamps with the Chime Bell and dash-strikes while the rest of the defense holds.
- **Hakushi, the White Page** (final). Three phases. It _reads your composition_: the element that dealt the most damage during the run becomes its Absorbed element (−35% damage from it) and the overcomer of that element becomes its weakness (+35%). Forces last-minute diversification, and it works against any build.

## 12. Maps, Procedural Generation and Difficulty

### 12.1 The Paper

A Panel is a 96×54 tile grid (72×40 to 128×72 by biome), shown in a tilted orthographic camera. Tiles: bare paper, rock, Pine Grove, Vein, Spring, River, Reeds, Mist, Wells, the Inkstone. Elevation has three tiers.

### 12.2 Generation pipeline (seeded)

1. **Height field:** layered simplex plus ridges for mountain biomes; 3 terrace tiers by quantizing.
2. **Rivers:** flow accumulation on the height field; width by catchment.
3. **Inkstone:** placed center-left on a flat tile.
4. **Wells:** 2–4 on the opposite and side edges, at least 36 tiles from the Inkstone, Poisson-spaced.
5. **Springs:** 2–3, with one guaranteed within 14 tiles of the Inkstone.
6. **Pigments:** a biome table picks 3–4 of the five. The richest vein is placed _near a Well_ (the greed-versus-risk rule). One vein is always within 20 tiles.
7. **Obstacles and Mist:** rocks, groves and Mist covering about 15%. Flood-fill ensures connectivity.
8. **Validation:** a solver bot attempts a minimal viable defense for the Panel’s tier within a budget band. Reject maps that are unwinnable or trivially easy.
9. **Dressing:** Seal-stone landmarks, calligraphy rocks, and shan-shui mountain layers for the backdrop. All non-gameplay.

### 12.3 Biomes (five at launch, four planned)

- **Bamboo Hollow** (tutorial tier). Wood-rich, Reeds everywhere. Blots and Erasers.
- **Pine Cliffs.** Strong elevation, easy Soot, Cinnabar cliffs. Thirst Moths.
- **Mirror Marsh.** Rivers and shell beds. Tides raise and lower the water level each Surge, flooding low channels. Splash heavy.
- **Frost Plain.** Channels freeze unless a Fire glyph sits on the line or a Heat Vein is tapped; Censors and Erasers. Scarce Soot.
- **The Blank** (final). Starts as bare paper with a single inked patch. Each Surge “paints” new terrain in as you defend.
- _Planned:_ Terraced Fields (Earth, gravity puzzles), Temple Garden (Censor-heavy), Dunes (Thirst, scarce Water), Lotus Lake (islands, Aqueducts).

### 12.4 Difficulty progression

- **Within a run:** Panel tier 1–5 raises Surge budgets, adds a second faction, then a third at tier 4, and introduces elites at tier 2. Stats do not scale.
- **Within a Panel:** a quiet opening (first Surge at 75 s, 50 s at tier 5), then Surges every 75–90 s so the factory can mature, ending in an elite or boss.
- **Pressure (long-term ladder, §13.4):** each level adds one rule, never a stat multiplier.

## 13. Run Structure and Meta-Progression

### 13.1 The Scroll (one run)

- **Standard run:** 5 Panels plus 3–4 non-combat nodes, 40–55 minutes. **Short Scroll:** 3 Panels, about 25 minutes (also the mobile default).
- The route is a branching map drawn on the scroll. Each Panel node shows a **scouting report**: biome, which pigment hues are on the map (for example _Cinnabar ×2, Malachite ×1, no Gofun_), factions, Omen, and reward tier. Choosing a route is part of deckbuilding, because it decides which hues you can afford to rely on.
- **Node types:** _Panel_ (standard), _Siege Panel_ (at most 6 glyphs, extra hero-centered Surges, bigger rewards), _Harvest Panel_ (rich veins, extra Wells, tight Surge cadence), _Elite Panel_ (optional; a Seal on success), _Teahouse_ (shop, Re-ink, Burn, heal), _Workshop_ (run-long machine upgrades such as Conduit, more Stencil slots), _Hermit_ (a short event), _Boss_.
- When a Panel ends it is _mounted_ onto the Scroll as a finished painted section.

### 13.2 Rewards

- After each Panel: choose 1 of 3 cards (always one Glyph/Radical, one Technique/Dip, one wildcard), plus Gold Leaf.
- After elites and bosses: a Seal and a hero **Boon** (pick 1 of 3 passive hero changes, such as “Dash leaves a Mark trail”).
- **Critic’s Review** at the end of every Panel grades Harmony (uptime of chains and cycles), Breath (average open space), Thrift (ink wasted or leaked) and Integrity. The grade pays 0–6 Gold Leaf and decides the style of the Panel’s frame on the scroll. It is an optional tension, never a gate.
- **Gold Leaf** is a run-only currency spent at Teahouses. It does not carry over between runs.

### 13.3 The Gallery: meta-progression with no power creep

Nothing in the meta game raises numbers. Everything it unlocks adds _breadth_: cards, Seals, Re-ink branches, heroes, biomes, Omens, Calligraphy Styles.

- **Mastery Challenges** (about 120 at launch) are the only unlock path, and each completes in ordinary play: “Trigger all five reactions in one Surge,” “Win a Panel with fewer than 5 glyphs,” “Complete a Perfect Cycle using five different glyphs,” “Earn an S at the Critic’s Review on a Frost Plain Panel.” There is no currency and no timer.
- Before a run you choose a hero, a starting Seal from your unlocked pool, a Calligraphy Style and a Pressure level.
- **Scroll archive:** every run’s finished painting and stats are kept on the Gallery wall. Each can be exported as an image or a short time-lapse of the painting forming.

### 13.4 Pressure ladder (each level adds one rule, never a stat multiplier)

1. Forecast shows only the next Surge.
2. Elite Panels gain a third Well.
3. Censors appear from Panel 2.
4. Hand size is 4.
5. Leak Puddles lure twice as strongly.
6. One fewer Spring per Panel (minimum 2).
7. Elites gain a second ability.
8. Surge intervals are 10 s shorter.
9. Plan Pause is disabled.
10. Hakushi begins with two Absorbed elements.

### 13.5 Calligraphy Styles (run modifiers)

- **Kaisho (regular):** the standard game.
- **Gyosho (running script):** 1.25× game speed, shorter Surges, +50% Gold Leaf.
- **Sosho (grass script):** a random Omen every Surge and an extra Seal choice. Chaotic, for experienced players.

### 13.6 Seals (relics)

About 60 at launch in five groups: Economy, Tempo, Composition, Combat, and **Forbidden** (risk for reward). Rule: no Seal gives a bare number. Each changes a _behavior_ with a trade-off.

- _Pine Resin Seal:_ Kilns produce +25% Soot but burn groves 15% faster.
- _Golden Ratio Seal:_ Open glyphs also fire 10% faster, but Roof radicals no longer ignore Crowded.
- _Seal of the Void (Forbidden):_ Perfect Cycle Shifts 0.9, but an Eraser joins every Surge.
- _Seal of Haste (Forbidden):_ Flourish draws 2 cards, but Marks last only 2 s.

### 13.7 Hermit events

Short vignettes with choices that alter the deck, Seals or the next Panel. Examples: a painter offers to repaint one card (a random upgrade, but the card may gain a flaw); a flooded bridge lets you skip a node at the cost of one hue’s Vat stock in the next Panel.

## 14. Replayability, Balancing and Retention

### 14.1 Where variety comes from

- 4 heroes × about 120 cards × 60 Seals × 3 Styles × 10 Pressure levels, over procedurally generated Panels whose resource subsets, elevations and Well positions differ every time.
- A grammar-driven Surge Director with five Approach Patterns, Omens and adaptive weighting. A boss pool with rule-changing mechanics.
- Archetypes that are genuinely different games: _Perfect Cycle Ring_ (a closed five-element loop), _Mark and Snipe_ (Calligrapher), _Reaction Cascade_ (Splasher), _Walking Fortress_ (Hand-radical glyphs carried by the Sealcutter), _Flood Engine_ (Water, Tide Gate and Vat bursts), _Crane Logistics_, _Dry Garden_ (few glyphs, huge Breath, Mirror multipliers), _Thin Deck_ (a 14-card deck cycling fast).

### 14.2 Balancing method

- **Power budget.** Every glyph has a budget of output per drop consumed. Area, utility and range cost damage. Costs and Sip rates enforce this, so a glyph cannot outscale its ink.
- **Hard guardrails.** Yield below 1.0 (cap 0.9 even with Seals), at most 3 Marks, one Flourish per 2 s, 3 s reaction cooldown, Crowded and Open Breath.
- **Bot simulation.** The sim is headless, so nightly Monte Carlo runs (10,000 runs, scripted bots for each archetype) flag any card or Seal that lifts win rate by more than 8 points when taken, any glyph with over 40% of total damage, and any archetype above 35% pick rate in winning runs.
- **Opt-in telemetry** after launch compares real play against the bots.

### 14.3 Retention without grinding

- Mastery Challenges and the Pressure ladder give long-term goals through skill, not time.
- **Daily Scroll:** a fixed seed, hero and Style, with a leaderboard by Critic’s score and time. **Weekly Brief:** one modifier plus a themed seed.
- **Gallery sharing** of finished paintings and time-lapses.
- **Workshop sharing** of Stencils and seeds (data only, no code).
- Expansions add a hero, two biomes, a faction, 12 Seals and about 20 cards. Seasonal free updates add Omens and Seals.
- Never used: login streaks, daily rewards, limited-time FOMO, timers or gates.

## 15. UI/UX and Player Feedback

### 15.1 Layout (PC)

- **Center:** the Paper. **Top edge:** the Forecast strip (the next two Surges with faction icons, Wells and tags, plus the Tide timer and a Call Early button). **Top right:** the Wheel, a pentagon of five inkwells filled to Vat stock; recent reactions flash on its inner star. **Top left:** Inkstone Integrity as 20 seal-dots on the scroll roller.
- **Bottom:** the Hand as five paper slips (tanzaku) with cost chips; draw and discard piles as paper stacks at the corners. **Bottom left:** hero Heart and Dash pips. **Left edge:** the Toolbox ribbon.
- The HUD fades to 40% when nothing needs attention.

### 15.2 Readability rules

- **Value hierarchy.** Paper and terrain stay lighter than 30% darkness. Structures use crisp dark linework plus one element wash. Enemies are the wettest, darkest, glossiest things on screen with bleeding edges. Telegraphs use hatched dry-brush lines in indigo, never vermilion (reserved for Fire).
- **Shape language.** Each element has a silhouette and pattern in addition to hue (Water: circle, Wood: vertical stroke, Fire: triangle, Earth: square, Metal: ring), so color-blind players lose nothing.
- **Flow readability.** Line thickness shows throughput; beads show direction; pooled ink shows back-pressure; a starving glyph slumps and its Charge pips go hollow.
- **Telegraphs.** At least 1 s ahead for any enemy attack and 3 s for boss sweeps, drawn as a visible sketch line before the real stroke lands.

### 15.3 Feedback

- 40 ms hit-stop on Marked hits. Strokes leave ink trails that remain on the paper and become part of the painting.
- A reaction writes its character on screen for a moment (for example 蒸 for _Steam_). Flourish flutters a card into the Hand.
- A broken chain is _audible_: the downstream notes drop out and a dissonant tone replaces them (see §16.3).
- A subtle Composition meter fills during a Panel and previews the Critic’s grade.

### 15.4 Onboarding (first ten minutes)

Panel 1 is a scripted lesson that introduces one system per Surge, with brush-written marginalia hints that can be dismissed.

1. Hero, Stroke and one free glyph.
2. Channels and the Seat.
3. Grinder and Dip (hue becomes damage type).
4. The Wheel and the first reaction.
5. The Hand and Flourish.
6. The Card Press and Stencils.

### 15.5 Controls and accessibility

- **PC:** WASD or left stick to move, mouse aim, left click Stroke, 1–5 play cards, Space Dash, E Interact, hold Tab for Plan Pause, Q Toolbox, R Stencils.
- **Mobile (landscape):** left virtual stick; tapping the right side strokes with auto-aim on Marked, then nearest; slips along the bottom swipe up to play and drag to place; two-finger tap is Plan Pause; pinch zooms.
- **Accessibility:** shape and pattern for every hue; high-contrast ink mode; reduced motion and flash; scalable UI; hold-to-toggle options; game speed 0.5–1×; full rebinding and controller support; screen-reader menus; subtitles; **Scribe Mode** (extra Integrity, longer Forecast, no Smudge) as a stigma-free assist option.

## 16. Art Direction, Rendering and Audio

### 16.1 The look

- **Sumi-e meets shan-shui.** Warm washi paper with visible fibers; the traditional _five tones of ink_ (burnt, thick, heavy, light, clear) for shading; the five element hues as translucent pigment washes. Mountains and mist in layered parallax planes behind the Paper.
- **Characters.** Low-poly (200–800 triangles) with hand-painted brush textures. Enemies are wet and glossy with bleeding edges; Erasers are outline-only, with the paper showing through. The hero carries a pale halo (Presence) and a brush tip that shows the current Tint.
- **Camera.** Tilted orthographic (about 35°) with gentle parallax and a slow breathing zoom during Calm.

### 16.2 Rendering pipeline (three.js)

1. **Scene.** A heightfield terrain mesh with a procedural paper-fiber normal map. Heroes, enemies and glyphs are instanced low-poly meshes with GPU vertex animation (up to 1,500 instances). Drops are instanced quads; channels are spline ribbons.
2. **Ink shading.** A 5-band toon ramp mapped to the five ink tones, a wet-edge rim, inverted-hull outlines with noise-varied width, and a 12 fps “line boil” jitter on outlines only so they feel hand-drawn.
3. **Wet canvas.** A half-resolution ping-pong RGBA16F target (about 960×540) storing pigment and wetness. Strokes, trails, reactions and deaths stamp into it, and a diffusion-advection pass guided by paper-fiber noise makes pigment bleed. **It is visual only.** Gameplay authority lives in the tile grid and drop graph, so the sim stays deterministic and the canvas can degrade gracefully on weak GPUs.
4. **Brush strokes.** Ribbon meshes along splines with pressure-driven width and a bristle-streak fragment shader; “flying white” comes from a noise threshold driven by stroke velocity.
5. **Post.** Paper grain multiply, darkened edges where ink pools, slight color misregistration, gentle vignette. No bloom.
6. **Scroll export.** Every canvas stamp is logged, so the finished Panel and the whole run can be re-rendered at 4K and as a time-lapse. The shared image is the real game image.
7. **Budgets.** 60 fps on integrated GPUs, 30 fps on mid-range phones, at most 300 draw calls, with adaptive quality tiers (canvas resolution, outline quality, particle counts).

### 16.3 Audio

- **The factory is an instrument.** Each drop passing a glyph plays that element’s note (Water A, Wood E, Fire G, Earth C, Metal D, the traditional pentatonic scale). A Perfect Cycle becomes a looping melody. Reactions sound chords. A broken chain drops notes out and substitutes a bent, out-of-scale tone, so players can _hear_ a problem before they see it.
- **Adaptive layers.** Guqin and koto for the base, shakuhachi for melody, taiko for Surges and bosses.
- **Foley.** Brush on paper, wet drips, folding paper. No voice-over; narrative text is brush-written marginalia.
- **Mix.** Enemy sounds are low-passed and ducked so the factory’s notes stay audible.

## 17. Monetization (Fair, Non-Pay-to-Win)

- **Premium purchase** at about $19.99 (regional pricing) on Steam and web, with a **free web demo** (Panels 1–2, Calligrapher). A lower-priced mobile port with the same content.
- **Expansions** at about $7.99–9.99: each adds a hero, two biomes, a faction, 12 Seals and about 20 cards. They add breadth, not power, and leaderboards are segmented by owned content, with a base-game board always present.
- **Cosmetics:** paper types, ink palettes (including color-blind-safe sets), brush skins, hero seals, music packs. Zero gameplay effect, bundled at $1.99–4.99. Some cosmetics are also earned through Mastery.
- **Free updates:** seasonal Omens, Seals and events, plus balance patches.
- **Never:** pay-to-win, boosters, randomized paid rewards, ads, energy or timers, premium currencies, login rewards, or selling unlocks or Gold Leaf.
- **Why it fits.** The value is replayable systems, and a premium model keeps the incentive on making those systems good.

## 18. Technical Scope and Development Plan

### 18.1 Stack and the engine question

- **Tooling:** TypeScript, Vite, Vitest, Playwright.
- **Renderer:** three.js (WebGPURenderer with TSL, WebGL2 fallback), tilted orthographic camera.
- **Sim:** custom deterministic fixed-step (30 Hz) on bitECS; typed arrays for drops and enemies; a Web Worker for Appetite flow fields.
- **UI:** Preact DOM overlay with CSS masks and SVG filters for brush-edged paper panels.
- **Audio:** Web Audio API (Tone.js for generative scheduling).
- **Packaging:** browser; Tauri plus steamworks.js for desktop; Capacitor for mobile.
- **Content:** typed JSON schemas (Zod) with hot reload. **Art:** Blender (glTF), Krita (brush and paper textures).

**Is there a better library than three.js?** For this look and a web-first release, three.js is the right default: custom shaders, depth, instancing and the widest NPR knowledge base. Alternatives considered: _Babylon.js_ (excellent tooling and node materials, heavier, a sound swap if artists need an in-engine shader editor); _PlayCanvas_ (best editor and mobile load times, smaller NPR community); _PixiJS v8_ (best for pure 2D ink sprites, but we want real depth for mist, elevation and instanced 3D, so it is best kept for the UI layer if at all); _Godot or Unity_ (best for console ports, but heavier web builds and slower custom-shader iteration). Because the sim is renderer-agnostic, a native port later reuses all game logic.

### 18.2 Architecture

- **Layers:** Sim (headless, deterministic) → snapshots → Presentation (three.js, interpolated), UI, and Audio (event bus).
- **Determinism:** seeded sfc32 RNG streams per system (map, Director, rewards, combat); integer tile coordinates; lookup-table trig; replays are a seed plus an input log; CI compares replay hashes across browsers.
- **Data-driven:** all stats in JSON, nothing hard-coded.
- **Budgets:** sim at most 4 ms per tick with 220 enemies and 600 drops; 60 fps rendering on target hardware.
- **Saves:** versioned JSON, a save at every node, Steam Cloud.
- **Localization:** EN, JA, ZH-Hans, ZH-Hant, KO, ES, FR, DE, PT-BR, RU from day one through string tables.

### 18.3 Essential systems (the minimum for a complete game)

1. Tile grid, terrain, elevation, Mist.
2. Flow graph: drops, back-pressure, splitters, filters, Sluices, leaks.
3. Seats and Sip & Shift with Harmony and Perfect Cycle.
4. Appetite flow fields and target selection.
5. Hero controller: Stroke, Tint, Mark, Dash, Interact, Presence.
6. Status and reaction engine; glyph and enemy behaviors.
7. Deck state machine: draw, discard, Rewash, Fold, Smudge, Redaction.
8. Surge Director and Forecast.
9. Panel generator with solver validation.
10. Run map, rewards, Seals, saves, Gallery and Mastery.
11. Wet canvas, ink shading, Scroll export.
12. UI, tutorial, accessibility.

### 18.4 Risks and mitigations

- **Ink readability:** strict value hierarchy, shape language, a Clarity mode with heavier outlines (default on mobile), and weekly grayscale and color-blind playtests.
- **Onboarding complexity:** one system per Surge, the Wheel as the only diagram, Stencils and Apprentices to remove tedium, demo telemetry on drop-off by minute.
- **Flow sim performance:** typed arrays, capped line lengths, worker offload.
- **Balance explosion:** power budget, hard guardrails, nightly bots.
- **Cross-browser determinism:** lookup-table trig, replay-hash CI.
- **Web mobile performance:** quality tiers, WebGL2 fallback, texture budgets.
- **Scope creep:** the _Pillar Test_. A feature must touch at least two of the four genres and use the Wheel, or it is cut.

## 19. Open Questions and Next Steps

- Do Presence and Mark keep the hero central once the factory runs well? If not, raise Mark’s multiplier or scale Presence with proximity.
- Is a 7 s draw too slow for small decks? Test 5–9 s.
- Is Perfect Cycle at Shift 0.6 too strong or too hard to reach? Test 0.5–0.7 with bots.
- Is Appetite readable enough? Consider a faint “scent” overlay on the paper during Plan Pause.
- **Immediate next steps:** build the Phase 0 gray-box in eight weeks, run ten blind playtests, and decide go or no-go on the Phase 0 gate.
