# DraftForge feature map

Update this file in the same pull request that changes a user-facing feature. Labels below are the literal strings in the page `textContent`. CSS may display some of them in uppercase; the stored text is what this map uses.

This map is for reviewers and for the person recording the demo. Start from the default synthetic pack unless a step says otherwise.

## Always on screen

### Product header and view tabs
- **What:** Names the app and switches the seven views.
- **Where:** Top of every view. Tabs: `Series Board`, `Pool Pressure`, `Tendencies`, `What-if Ban`, `Draft Edge`, `Match-Prep Report`, `Data & Import`.
- **Use:** Click a tab. The matching view opens and that tab is marked as the current page. `Skip to content` moves focus to the view.

### Prep path
- **What:** Shows the eight demo steps and which one is current.
- **Where:** Under the header on every view. Steps: `Create a series`, `Ban & pick`, `Undo`, `Finish Game 1 and record the winner`, `Fearless locks - Game 2`, `Trends & evidence`, `Simulate a ban`, `Export report`. The current step also shows `Current`.
- **Use:** Click a step that is a link. `Create a series`, `Ban & pick`, `Finish Game 1 and record the winner`, and `Fearless locks - Game 2` open `Series Board`. `Trends & evidence` opens `Tendencies`. `Simulate a ban` opens `What-if Ban`. `Export report` opens `Match-Prep Report`. `Undo` is plain text, not a link: use the `Undo` button on `Series Board`.

### Context bar
- **What:** Shows the active dataset and the current series.
- **Where:** Under the prep path on every view. The badge reads `synthetic data` on the default pack, or `imported data` after a successful import.
- **Use:** Read the format, Fearless mode, game number, Blue and Red teams, and score. No click is required.

### Notices and Dismiss
- **What:** Shows a demo, load, or error message.
- **Where:** Under the context bar when a notice exists. Demo URLs show `Demo scenario "game2-locks"` and the other scenario names the same way.
- **Use:** Click `Dismiss`. The notice disappears. The series itself stays as it is.

### Riot notice
- **What:** The required third-party notice.
- **Where:** Footer of every view.
- **Use:** Read only. The first paragraph is the official Riot notice and must stay literal.

## Series Board

Open the `Series Board` tab, or prep-path steps `Create a series`, `Ban & pick`, `Finish Game 1 and record the winner`, or `Fearless locks - Game 2`.

### Series setup, Configure, Start new series
- **What:** Starts a new Bo1, Bo3, or Bo5 series.
- **Where:** `Series Board`. The summary shows `Series setup`, the short badge `synthetic` (or `imported`), and `Configure`.
- **Use:** Click `Configure` to open the form. Set `Format` (`Bo1`, `Bo3`, `Bo5`), `Fearless mode` (`Shared (hard): picks are locked for both teams`, `Per team (soft): picks are locked for the team that played them`, or `Off: standard draft`), `Patch`, `Our team`, `Rival team`, and `Our side in Game 1` (`Blue` or `Red`). Click `Start new series`. The board resets to Game 1 with 0 actions. The note `Starting a new series discards the current one (use Save JSON first).` stays visible while the form is open.

### Ban and pick
- **What:** Records the next ban or pick in draft order.
- **Where:** `Series Board`, prep-path step `Ban & pick`. The `Next action` bar names the step, team, and `Blue`/`Red` plus `ban` or `pick`.
- **Use:** Click an available champion in the champion pool. The champion appears in that side's ban or pick slot, the action count rises, and `Next action` moves to the following step. A champion that cannot be chosen stays disabled.

### Champion pool search, role filters, Show all champions
- **What:** Finds a champion in the pool.
- **Where:** `Series Board`, champion pool panel. Role buttons: `All`, `Top`, `Jgl`, `Mid`, `Bot`, `Sup`.
- **Use:** Type in the search field (accessible name `Search champion`) and/or click a role. The grid keeps only matching champions. If none match, the panel shows `No champions match.` Click `Show all champions` to clear the search and role filter and return focus to the search field.

### Fearless locks
- **What:** Shows champions that cannot be picked again under the current Fearless mode.
- **Where:** `Series Board`. Prep-path step `Fearless locks - Game 2` opens this view. Locked champions show `LOCKED (both)`, `LOCKED (Blue)`, or `LOCKED (Red)`, often with `G1` or another game number. A champion already used in the current game shows `USED`. The line `Picked in earlier games (Fearless-locked as the mode dictates):` lists those picks, or `none yet`.
- **Use:** Open `/?demo=game2-locks#/board` or finish Game 1 and start Game 2. Locked champions are disabled in the pool. The pool badge shows the locked count, for example `10 Fearless-locked`. The `Next action` bar also shows a locked count.

### Undo and Redo
- **What:** Reverses or restores the last draft action.
- **Where:** `Series Board`, buttons `Undo` and `Redo`. Prep-path step `Undo` is not a link.
- **Use:** After at least one ban or pick, click `Undo`. The last action disappears and `Redo` becomes available. Click `Redo` to restore it. Ctrl+Z undoes and Ctrl+Y redoes when focus is not in a text field. `Undo` stays disabled until there is history.

### Finish the game and record the winner
- **What:** Closes a completed draft and starts the next game, or ends the series.
- **Where:** `Series Board`, prep-path step `Finish Game 1 and record the winner`.
- **Use:** Complete all 20 actions. The board shows `Draft complete.` and `Record the winner to lock this game's picks and start the next one:`. Click `{team} (Blue) won` or `{team} (Red) won`. The finished game shows `Winner`. If the series is not over, the next game starts. The `Next action` bar reads `Game {n} draft complete · Record winner` until a winner is recorded, then continues with the next game. When the series is decided, the bar reads `Series finished` and the scoreline shows `Series finished`.

### Save JSON and Load JSON
- **What:** Saves the current series to a file, or restores one.
- **Where:** `Series Board`, buttons `Save JSON` and `Load JSON`.
- **Use:** Click `Save JSON` to download `draftforge-series-{id}.json`. Click `Load JSON` and choose that file. A valid file restores the series. An invalid file leaves the current series unchanged and shows a notice that starts with `Cannot load series:`. Click `Dismiss` to clear the notice.

### Pool pressure alert on the board
- **What:** Warns when a role is down to 3 or fewer viable champions.
- **Where:** `Series Board`, above the draft order, when an alert exists. The text includes `Pool pressure alert:` and `See the Pool Pressure view.`
- **Use:** Read the alert, then open the `Pool Pressure` tab for the per-role detail. `/?demo=pool-alert#/board` starts a series that can show this alert.

### Draft order and game cards
- **What:** Shows the 20-step order and each game's bans and picks.
- **Where:** `Series Board`. Phase labels include `Ban 1`, `Pick 1`, `Ban 2`, and `Pick 2`. Each chip shows the step number, `Blue` or `Red`, and `ban` or `pick`.
- **Use:** Read only. The next chip and the next empty slot are the current action. Completed games stay visible above the current game.

## Pool Pressure

- **What:** Shows how many viable champions each team still has in each role.
- **Where:** `Pool Pressure` tab.
- **Use:** Read the Blue and Red panels. Each role shows a player, a remaining count, and either `{n} viable`, `ALERT: {n} viable left (≤ 3)`, `CRITICAL: {n} viable left (≤ 3)`, or `no pool data`. Move `Viability threshold (comfort)` to change who counts as viable. With no alert, the page says `No role is at or below 3 viable champions.` `/?demo=pool-alert#/pool` opens a narrow-pool series.

## Tendencies and evidence

- **What:** Shows the rival's pick, ban, and archetype rates with sample size and a 95% Wilson interval.
- **Where:** `Tendencies` tab, or prep-path step `Trends & evidence`. The panel title starts with `Tendency Panel:`.
- **Use:** Change `Rival`, `Patch`, `Side played`, `Game phase`, or `Role`. Tables update: `Champion picks`, `First-round bans made`, `Archetype of picks (share of games)`, `Archetype shift: Game 1 vs Game 3+`, `Champion shift: Game 1 vs Game 3+`. Rows with a small sample show `low n`. If a filter combination has no rows, the table says `No data for the current filters.` Click a `{n} series` button to open the evidence panel titled `Evidence`, which lists the supporting series. Click `Close`, or press Escape, to dismiss it.

## What-if Ban

- **What:** Simulates banning one champion in Game 1 against the rival.
- **Where:** `What-if Ban` tab, or prep-path step `Simulate a ban`.
- **Use:** Choose `Champion to ban in G1`, or click one of `Their most-picked champions in G1:`. The result card `Evidence status` shows `evidence available` or `insufficient sample`. With enough history, a `Recommendation.` and the pivot table appear. With a small sample, the page shows `insufficient sample` and blocks the historical recommendation. The lower card shows the rival pool impact by role. Choosing the empty option `Select a champion...` shows `No ban selected.` `/?demo=whatif-insufficient#/whatif` opens a champion whose sample is too small.

## Draft Edge

- **What:** Shows a heuristic 0-100 index for the current draft. It is not a win probability.
- **Where:** `Draft Edge` tab.
- **Use:** Read both team indexes. The page shows `Model on synthetic data`, `Not calibrated`, and `Heuristic index, not a win probability`. `Contribution breakdown (blue logit)` lists each factor. Open `Method and limits of this index` for the method notes. `/?demo=edge-midgame#/edge` opens a mid-draft game.

## Match-Prep Report

- **What:** Builds the match-prep report from the current series.
- **Where:** `Match-Prep Report` tab, or prep-path step `Export report`.
- **Use:** The default tab is `Preview`, a rendered report. Click `Markdown`, `Printable HTML`, or `JSON` to see that source. Click `Download Markdown (.md)`, `Download HTML`, or `Download JSON` to save the file. `Open printable HTML` opens the printable report in a new tab. `Print / save as PDF` stays disabled until `Printable HTML` is selected; then it opens the print dialog. `Refresh` updates the generated timestamp.

## Data & Import

- **What:** Shows the active dataset and imports a DraftForge v1 file.
- **Where:** `Data & Import` tab.
- **Use:** `Active dataset` describes the current pack. `Back to the default synthetic dataset` is disabled while the synthetic pack is active. To import, use `Choose a .json or .csv file` or paste into `Or paste DF v1 JSON / CSV`, set `Fearless mode of this data (CSV; JSON may override)`, then click `Validate and import`. A valid import shows `Import OK.` and replaces the dataset. An invalid import shows `Import rejected:` and `Nothing was changed.` plus `Fix the listed lines, or download a sample file and import that instead.` The current dataset stays active. `Download sample JSON (12 series)` and `Download sample CSV (12 series)` save valid examples. After a successful import, `Back to the default synthetic dataset` becomes available and restores the synthetic pack.

## Demo scenarios

Add `?demo=` before the hash. Each scenario uses the synthetic pack and shows a dismissible notice.

| URL | Opens | What you should see |
|---|---|---|
| `/?demo=game2-locks#/board` | Series Board | Game 1 finished, Game 2 in progress, Fearless locks visible |
| `/?demo=pool-alert#/pool` | Pool Pressure | A series built around a narrow pool |
| `/?demo=edge-midgame#/edge` | Draft Edge | A mid-game draft with picks already on the board |
| `/?demo=whatif-insufficient#/whatif` | What-if Ban | `insufficient sample` for the selected champion |

Remove `?demo` from the address to start from a fresh series.
