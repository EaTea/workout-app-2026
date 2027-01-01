# Let's Work!

A mobile-first web app for following an 8-week "Explosive Endurance" training
program. Today it shows today's session from `public/program.json` (with
deload weeks applied), turns max-based reps into concrete targets from your
tested maxes, shows exercise details (cues, alternative, evidence,
progression) and has a settings screen. The first time you open it (no start
date yet) it shows a program overview instead: the 8 weeks and their phases, a
typical week, the order of every session, and one "Start Day 1: Upper: pull"
button that saves today as Day 1 and opens Today. Later the overview is one tap
away from the "Program overview" link on Today and in Settings. Each training day on the overview
is a link to a read-only day plan (`#/plan/<day>/<week>`): every block and exercise with that week's doses,
a week picker (1 to 8, opening on the current week while the program runs, otherwise week 1), the phase's
changes, and a "Changed: ... in week N" line under whatever differs from the previous week. EMOM rows have a "Start EMOM" button
that opens a full-screen timer with a beep and vibration each minute and a
3-2-1 countdown (the beeps ask Safari 16.4+ to play through an iPhone's
silent switch; older iOS versions may still mute them, and iOS Safari has no
vibration). For an EMOM that records reps, a row under the clock shows the minute, a − / + rep stepper (starting at the same pre-fill the log screen uses, so it follows the reps you logged the minute before) and a "Log N reps" button; the timer keeps running. A row of chips, one per minute, shows what each minute logged ("·" if nothing yet, "skip" if skipped) with the total under it; tap a chip to fill in or correct that minute ("Update to N reps"). A tapped chip, or a stepper change not yet logged, keeps the row on that minute through the beep until you log it or tap another chip; then the row goes back to the current minute. The row's count on Today updates when the timer closes. The heavy bag and wall sit timers have the same "Log set N" button for each round (not during the gear-up break), which logs that round as a set. The heavy bag timer opens with a 2:00 "GEAR UP" countdown
(wrap hands, gloves on) that beeps 3-2-1 and then starts round 1 by itself, or
sooner when you tap "Ready". To keep a stray tap from throwing away part of a timer, Skip on every timer (EMOM, heavy bag, wall sit, rest) sits behind "More ⋯": tap it and a row opens with the real skip (above the buttons, or above the minute chips on an EMOM so it never covers Log) ("Skip to minute N ›", "Skip work ›", "Skip rest ›", "End rest ›", or "Finish ›" on the last part), which ignores taps for its first 0.3 s; the row closes after 5 s, on ✕, on "Less ⋯", or when the timer moves on. Only the gear-up's "Ready" is still one tap. The heavy bag and Day 6 wall sit rows have a "Start timer"
interval timer and rows with a prescribed rest (and superset blocks) have a
"Rest 30s" button, all with adjustable numbers before Start. The Back button or gesture closes an open timer
(and stays on the same screen). A rest timer closes by itself about 1.5 s after it
finishes (tap Done to close it sooner); the other timers wait on Done. The screen stays awake while a timer is open,
and on Today and the log screen while a session is in progress (from its first
logged set until every set is logged, or until midnight; needs a browser with the Screen Wake Lock API, e.g. iOS Safari 16.4+), and
Today shows an "It's a new day" banner (with a button to switch) if left open past midnight.
If a session was left part done and the app is reopened the next day, Today
offers "Finish Day N today (K exercises left)": it adds only yesterday's
unfinished exercises to today's session (no warm-up; a half-done exercise
brings just its sets left, noted "2 of 6 done yesterday"), on the rest day
too, with Undo until the first set. Last night's sets stay under their own
date in History.

Tapping an exercise on Today opens its log screen, scrolled to the top: tick sets off one at a time
with reps and kg steppers (pre-filled from the previous set or the plan; kg
moves in 2.5 kg steps and the number can be tapped to type, e.g. 22.5), an
optional note, Skip, and "Log all as planned" (handy after an EMOM; it keeps
the edits made to the current set). Logging a set that has a prescribed rest
opens the rest timer already running. A worded target such as "8 per side"
or "30 steps" pre-fills its number (a range's low end); times, distances and
songs ("10s hold", "30-40 m", "1 song") leave the reps box empty. Logged sets can be
tapped to edit or delete (delete asks for a second tap), and Today rows show progress such as "2/6". The log
is kept in this browser's local storage (nothing is sent anywhere); the
exercise details sheet is behind the ⓘ button on the log screen. Skip records the current set as skipped: it is not logged, shows as "Skipped", and counts as done for the exercise (Today shows, for example, "✓ 0/6 · 6 skipped"); tapping a skipped set and logging it replaces the skip. A day with only skipped sets has no History card. Coming back from a set scrolls Today to the next exercise that still has a set to do, not to the top of the day (or stays put when none is left). "Last time"
hints (last week's same day and block type, else the same kind of block on
another day) show on Today rows and the log screen. The History tab lists logged
sessions, newest first, with a summary per exercise. It shows the latest 2
program weeks, and a "Show older weeks" button under the last card adds 2 more
at a time. Tap an exercise to see its sets and tap a set to edit or delete
it. History opens with a Progress card, which always covers the whole log,
not just the weeks shown:
pick a strength exercise to see its best reps per session over weeks 1–8 (and
the heaviest load, when any was logged), with deload weeks shaded and the same
numbers in a table below. On every week 8 training day Today opens
with a "Retest week" card: steppers (starting at your current maxes) and a
"Save max" button per exercise for pull-ups and dips. Saving stamps the max with
today's real date and switches week 8's EMOM targets to the new max at once; the
card stays until both are saved that week, and "Not today" hides it for that
date only. The card also has an optional "Best broad jump" field (same
stepper, blank and Clear rules as the weekly check-in, with "Best recent") and
its own "Save jump" button. It does not hold the card while a max is still to
do, but once both maxes are saved the card stays with only the jump block until
a jump is saved that week; "Skip jump" there hides it for the rest of the week. In a `?date=` preview of another day both cards show but can't
save. On other training days (weeks 1-7), until the week's check is saved,
Today opens with a "Weekly check-in" card: best broad jump (metres, 0.01 steps
or tap the number to type it) and max pull-ups, either of which may be left
blank (both start blank; the first tap on a stepper starts from "Best
recent", and "Clear" goes back to blank). Each shows "Best recent" (the best of
the previous 3 checks that recorded it) and a percentage pill; a drop of more than 10% shows the
program's `fatigueCheck.rule` text as a warning on the card, and after saving
as a dismissible banner on Today for the rest of that week. "Remind me
tomorrow" hides the card for that date only. Saving the week 8 retest of
pull-ups and/or the broad jump records them as that week's check, whichever is
saved first, the other merging into it later. With the shoulder flagged on
the shown date the check-in replaces "Max pull-ups" with "Skip while your
shoulder is flagged" (a blank is saved as no pull-up value), and the retest
holds pull-ups and dips back while it is flagged and for the 14 days after it is
cleared ("Pull-ups and dips aren't retested while your shoulder is flagged or in
its first two weeks back."; the jump stays, and the EMOMs keep week 7's figure as
when no max is saved). A pull-up drop of more than 10% adds "A drop is common after
time off." when a shoulder injury was active or cleared in the 28
days before that check. Checks are stored in
`localStorage` under `<programId>.fatigue` (`explosive-endurance.fatigue` for Explosive Endurance). It is a static site
(Vite + TypeScript, no UI framework).

**Where data is kept.** Every program keeps its own data in `localStorage`
under keys that start with its id from `programs.json`: `<programId>.settings`,
`.max-history`, `.log`, `.fatigue`, `.checkin-snoozed`,
`.fatigue-warning-dismissed`, `.rotation-dismissed`, `.retest-dismissed`,
`.retest-jump-skipped`, `.no-equipment` (swap ticks per date, pruned after
14 days, not exported), `.combines` (days combined into another day's session)
`.optional-block-choices` (optional blocks such as boxing skipped on a
date), `.injuries` (the flagged and cleared injuries) and `.breaks` (the breaks
from training; all four are exported and imported), `.injury-choices` ("Add it back" and "Half sets today" per date,
pruned after 14 days, not exported), plus the backup keys `.log.corrupt-<time>`,
`.fatigue.corrupt-<time>` and `.import-backup-<time>`. For Explosive Endurance
(`explosive-endurance`) these are the keys the app has always used. One key is
app-wide: `workout-app.active-program` (JSON `{"version":1,"programId":"..."}`)
says which program runs (see "Choosing a program" below for what happens when
it is missing or names a program that is not in `programs.json`). The service worker's reload
guard is app-wide too, but it lives in `sessionStorage` (not `localStorage`) and
only lasts for the browser tab. The keys are built in `src/storage/programKeys.ts`.

## Programs

The app can hold more than one program; `public/programs.json` lists them (see
"Editing program.json"). Two are shipped:

- **Explosive Endurance** (`public/program.json`): the 8-week explosive and
  muscular-endurance program described above.
- **Steady Strength** (`public/steady-strength.json`): a gentle 8-week program
  for someone aged 75 or over, including people with a history of lower-back
  disc problems. It favours short isometric holds, balance practice and light
  strength work with a band, body weight or a kitchen counter, to keep the core,
  legs, wrists and shoulders strong and stable. The week is three main
  sessions of about 30 minutes (Day 1 Legs and core, Day 3 Shoulders, wrists and
  core, Day 5 Whole body), balance and walking sessions of about 15 minutes on
  Days 2, 4 and 6, and Day 7 rest: about 2 h 15 min a week. Holds are
  interval items that grow by 5 seconds in weeks 3-5 and 10 seconds in weeks 6-8
  (phases Settle in, Build and Strengthen); there are no easy weeks. Each
  exercise's evidence link is a DOI, and the file's `program.safety` list holds
  the safety notes. **It is general exercise guidance, not medical advice:
  check with your doctor or physiotherapist before starting, especially after
  slipped discs, with osteoporosis, heart or blood pressure problems, or after
  a recent fall or operation.**

`program.safety` is an optional list of non-empty strings in the `program`
object; a program without it (Explosive Endurance) has no safety notes.

### Choosing a program

The picker, "Choose your program" (`#/programs`), has one large card per program
in `programs.json` order, built only from the program's own data: its name,
goal and the same "8 weeks · 6 training days a week · about 4 h 45 min a week"
headline the Overview shows. The program you are running is marked "Current".
A program whose file can't be loaded or parsed gets a disabled card saying
"This program can't be loaded:" followed by the error (which names the file);
it never blocks the other programs. Tapping a card saves it as the active
program (`workout-app.active-program`), opens its Overview and reloads the page,
because the app holds one program's storage keys and data from startup.

How the first program is chosen, at every start:

1. A saved choice that is in `programs.json` and loads: that program runs.
   If its file is broken, the error card appears with a "Switch program" link.
2. A saved choice that is no longer in `programs.json`: the picker.
3. Nothing saved, but Explosive Endurance already has data (a start date, a
   logged session or a saved max): Explosive Endurance runs, and nothing is
   written, so a phone that used the app before programs existed is unchanged.
4. Otherwise (a new phone or a cleared browser): the picker, as the whole app.

Safety notes: a program with `program.safety` (Steady Strength) shows its first
note, "This is not medical advice. Check with your doctor or physiotherapist
before starting...", on its picker card; a "Before you start" card listing all
the notes as the last card on its Overview, just above the Start button (shown
every time, and it never blocks Start); and a small "Safety notes" link under
Today's header that opens the same list in the bottom sheet (Back, Close,
Escape or a tap outside closes it). A program without safety notes (Explosive
Endurance) shows none of these.

Injuries: in Explosive Endurance (a program whose file tags exercises with
`loads`; Steady Strength shows nothing), Settings has an "Injury" card, and
Today an "I'm injured" link to it. Pick the area (the shoulder), the side and
an optional note, then "Flag it": the "Get your shoulder checked" sheet opens
once, and Today shows a banner ("Right shoulder · since 22 Nov", "Pain-free
only.", with a "When to get it checked" button) for as long as it is flagged.
The flag always starts today's real date, never a `?date=` preview. "My
shoulder feels OK" asks first ("The app can't tell whether your shoulder is
ready...") and then clears it; cleared injuries are listed as past injuries.
The app never says an injury has healed.

While the shoulder is flagged, Today, the log screen and the timers train the
same injured session. An "avoid" exercise is one line ("Left out for your
shoulder · Add it back"; an all-left-out Boxing block says "Boxing left out
for your shoulder") with no Start or Log controls, and it isn't counted.
"Add it back" brings it back for that date only, at half the sets and "Pain-free
only · stop if it hurts" (not on a future `?date=` preview). A stand-in shows
as "Instead of <original>" and logs under its own exercise, with no "No
equipment" tick. Kept "caution" rows say "Pain-free only". If nothing but the
warm-up would be left (Day 3) the header reads "Shoulder-free session ·
instead of Day 3 (Upper: push)".

After the flag is cleared everything is as written. For 14 days after the
clearing date, each exercise the injury would have kept out (an "avoid" one,
left out or stood in for) says "First time back · pain-free only" in the first
session it appears in, until a set of it is logged on a later date (the
clearing date counts). That row offers "Half sets today": the "Add it back"
halving (warm-ups never halved), for that date only, and the header minutes
are re-estimated.

History marks a day an area was flagged: its card shows a small tag ("Right
shoulder"), "Left out: Pull-ups, ..." and each stand-in ("Lying leg raise
instead of Hanging leg raise"). These are worked out from the injury dates and
the program when the card is drawn, never stored (a combined day shows only the
tag; exercises added back and logged count as done, not left out). Days with no
logged sets still get no card.

Taking a break: Settings has a "Break from training" card, and Today a "Take a
break" link to it. A break starts today (never a `?date=` preview) and lasts 1
to 56 days, with an optional note ("Physio: rest the neck"). While it runs the
schedule stops: Today says "On a break" with the note and the day training
resumes, and the program picks up on the next day, so a week's break moves
everything after it a week later (the break days are not counted as program
days). "End the break today" on Today or in Settings ends it early; ended and
coming breaks are listed under "Past breaks" and "Coming up". History shows a
line for each break. After a break of 7 days or more, each main-block exercise
not yet trained since the break says "First session back · pain-free only" for
the 14 days after it and offers "Half sets today", as after an injury, and a check-in drop up to 28
days after it adds "A drop is common after time off." A break and an injury
flag can overlap; the flag still applies. Breaks are stored under
`<programId>.breaks` (a versioned `{ "version": 1, "breaks": [ { "from", "to",
"note"? } ] }`, `to` being the first day back) and are carried by the JSON
export and import.

"Show me": in Steady Strength, a large "▶ Show me" button sits beside each
exercise that has an animation, on Today, on the day plan, and in the log
screen's header next to ⓘ. It opens a full-screen 3D mannequin showing one
slow rep (or a short hold) with a step label, a one-line cue, Pause, Slower
and Turn; with "Reduce motion" on it shows still positions and a "Next step"
button, and without WebGL it draws a flat figure. Back, Escape or Close
closes it. Explosive Endurance rows have no button.

So the order of `programs.json` no longer decides what opens. To switch later,
use "Switch program" at the top of the Overview, or the "Program: `<name>` ·
Switch program" row in Settings. Switching never deletes anything: each program
keeps its own start date, maxes, log and check-ins, so switching back finds
everything as it was. Settings shows a "Max reps" field only for exercises the
program marks `maxTested`, so Steady Strength has none.

## Install

Requires Node 22.

```sh
npm ci
```

## Run (development)

```sh
npm run dev
```

To preview another day, add `?date=YYYY-MM-DD` to the URL (e.g.
`http://localhost:5173/?date=2026-11-09`); it previews that day on the Today
screen and also sets the start date when you tap Start Day 1 on the overview, but never changes
when maxes count as saved. A "Previewing 16 Nov · back to today" strip shows on
Today and the log screen while it is in use; past dates can be logged to
(backfilling), future ones cannot. E2E tests use it too.

## Build and preview

```sh
npm run build      # type-checks, then writes the site to dist/
npm run preview    # serves dist/ locally (http://localhost:4173)
```

## Tests

```sh
npm test           # unit tests (Vitest)
npm run test:e2e   # end-to-end tests (Playwright, iPhone 13 profile)
```

The E2E run builds the app and serves it with `vite preview` automatically.
It needs a Playwright Chromium browser installed (`npx playwright install chromium`).
CI runs the same suite; see "Deployment" below.

## Measuring startup time

```sh
npm run bench:startup
```

This builds the app, serves it with `vite preview` on port 4174, and times
how long Today takes to appear with an empty log, a year of daily sessions
and two years of them. It uses Chromium with the iPhone 13 viewport and the
CPU slowed 4×, measures from navigation start until the first Today row is in the page
(timed inside the page), and prints the min, median and max of 11 runs per size. The fake logs come from
`src/bench/longLog.ts`. Like the E2E suite, it needs the Playwright Chromium
browser. Run it from the repo root through npm (it reads `public/program.json`
and `node_modules/.bin/vite` by relative path), with Node 22.18 or later (the
script is TypeScript run directly by Node's type stripping). It isn't run in CI, because timings on shared runners vary too much.

If you write your own timing test, seed storage before the timed page load,
for example with `page.evaluate` on another page of the site. Don't seed with
`page.addInitScript`. That script runs at the start of every page load on the
slowed CPU, so writing a multi-megabyte log gets timed as if it were the app.
In our runs it added about 0.1 s at two years, and the extra grows with the size of the log.

## Checking the drawings

The "Show me" figures can be looked at all at once as a contact sheet: one
labelled picture for every hold of every Steady Strength demo (plus one extra
at the other main camera angle), drawn with the real 3D renderer.

```sh
node docs/demos/render.cjs sheet.png                 # every demo
node docs/demos/render.cjs sheet.png sit_to_stand head_turns   # only these
```

It starts Vite on a free port, draws the page `docs/demos/contactSheet.html`
in headless Chromium (software WebGL, so no GPU is needed), writes one PNG and
stops Vite again. It needs a Playwright Chromium browser installed
(`npx playwright install chromium`).

## Editing program.json

`public/program.json` is the Explosive Endurance program. If you break
something that would make a session wrong (wrong type, missing field, unknown
exercise id, a week with no progression phase) the app shows an error card
naming the file and the path; a field the app doesn't recognise is only a
warning: the field is ignored, the session still loads, and an amber banner on
Today lists each one. A misspelt field name (say `weeklyIncreese`) is ignored
too, so that part of the session is missing; the banner suggests the fix ("did
you mean "weeklyIncrease"?") and opens its list straight away when it spots a
likely typo.

`public/programs.json` is the catalogue of programs: a list of
`{ "id": "explosive-endurance", "file": "program.json" }` entries (ids use
lowercase letters, digits and hyphens; `file` is a plain `.json` file name in
`public/`). The app loads the catalogue first, then every program file it
lists, so the picker can show each one. A bad catalogue shows the error card,
naming the file and the path (e.g. `./programs.json: programs[0].id`); a bad
program file only disables its own picker card (or, if it is the chosen
program, shows the error card with a "Switch program" link).

**Warning: never change an existing program's `id`.** The id names that
program's storage keys (`<id>.log` and so on), so renaming it strands the
program's data under the old keys, and backups made under the old id would be
refused. Entries appear on the picker in catalogue order, so reordering them
only changes the order of the cards (what opens at start is decided as in
"Choosing a program"). Add new programs at the end.

A program file may leave out `fatigueCheck`, `warmupRotation` and
`coreProgressions`. Without `fatigueCheck` there is no weekly check-in, drop
banner or retest broad jump; without `warmupRotation` warm-ups never rotate and
there is no rotation card. When a section is present it is checked as before.

An optional `combining` section, `{ "pairs": [[1, 2], [2, 3]] }`, lists the day
pairs Today may offer to merge into one session (each pair is two training days
next to each other, lower day first). A bad pair is shown as a warning and
ignored; without the section combining is never offered.

`days[].day` and `restDay` are whole numbers from 1 to 7: Day 1 is the session
on your start date, and Day 7 is the rest day in the shipped program (not
weekday names). A progression phase can set `"retest": true`; EMOMs in that
week hold the previous week's reps until you save a new max for that exercise
during the week (Today shows a retest card for it in week 8; Settings works
too); then they use that max with no weekly increase. The held reps use the
max that was in effect on the last week 7 day with that EMOM (every saved max is kept as a
dated history in its own `localStorage` key, `<programId>.max-history`,
separate from `<programId>.settings` so an older copy of the app can't
wipe it; clearing a max keeps its history), so a max raised later in week 7
doesn't change them.

A progression phase can also set `"timerAdjustments"`, whole seconds (negative
allowed, either key optional): `"intervalWorkSec"` is added to every interval
item's `workSec` range (heavy bag) and `"coreRestBetweenPairsSec"` to every
core block's `restSecBetweenPairs`, never going below the timer's 5 second
floor. The shipped program sets `{"intervalWorkSec": 5,
"coreRestBetweenPairsSec": -15}` on weeks 5-7 (Power endurance), so Today
shows the adjusted numbers with a "Power endurance: +5s work" / "−15s rest"
line and the timers start from them. Explosive rest is not adjusted. The
adjustment applies to every week of the phase it is set on, including a
deload week if you put it on one.

An item can opt out of all the week-by-week changes with `"sameEveryWeek": true`
(optional, true or false, default false): it gets no timer adjustment and no
deload halving of its sets, minutes or rounds, so it is the same in all 8 weeks
(and Today shows no "Power endurance" line for it; in deload and power
endurance weeks its row says "Same every week" instead). The shipped program
uses it for the Day 6 wall sit (a finisher after the Zercher split squat: 5
rounds of 90s with 60s rest, Day 6 is ~42 min) and for the Day 5 finisher, a
solo jazz practice session (Day 5 is ~78 min): a vernacular step ladder (30s on
each of 12 steps, about 6 min of music), four routines (The Big Apple, The Shim Sham, The
Tranky Doo and Mama's Stew, one run-through of each with 60s rest), then a
closing drill that depends on the week (table below). A `sameEveryWeek` that is anything but true or false is
an error, and so is combining it with `weeklyIncrease` or putting it in a block
with its own `rounds` or `minutes` (both would still change from week to week).

The Day 5 closing drills by week:

| Weeks | Closing drill |
| --- | --- |
| 1, 5 | Musicality rules: 2 songs of freestyle, one rule each, 60s rest |
| 2, 6 | Charleston intervals: 6 rounds of 30s work / 30s rest, on the interval timer |
| 3, 7 | Drawn steps in AABA: 2 songs, 60s rest; the app draws 1 to 3 steps for each song, to work into each phrase (two A bars, one B bar, an A bar) |
| 4, 8 | Five-move freestyle: 1 song of step, stomp off, slide, kick or hold |

A whole block can be made optional with a block-level `"optional": { "label":
"Boxing" }` (the shipped Day 1 heavy bag finisher has it, and the Day 5 solo
jazz finisher is `"optional": { "label": "Solo jazz", "minutes": 29 }`). Today
then asks "Boxing today?" under the header, with **Yes** (the default, the
program as written) and **Skip**. Once skipped, the block shows as one line,
"Boxing skipped today · Add it back", which keeps its block number; "Add it
back" is the way to change your mind. A skipped block is no longer counted in
the header's blocks and minutes (the minutes are the block's
`optional.minutes` when given, a whole number from 1 to 120 and otherwise an
error; without it, the length of the block's default interval timer plan,
rounded to the nearest minute, so a block with no interval item needs
`minutes` for the header to drop) or in whether the session is
complete, and History notes "Boxing skipped". The question is only offered
for today and earlier dates, and the choice is final once a set of that block
is logged: logged sets always win over a skip. `label` must be non-empty text
and `optional` must be an object, otherwise the file is an error. This is not
the item-level `"optional": true` (side plank, hollow hold), which only means
"shown, but doesn't hold up completion".

An item can run in only some weeks with `"weeks"`, a list of program weeks:
`{ "exercise": "plyo_push_up", "weeks": [1, 3, 5, 7], ... }` shows that item in
weeks 1, 3, 5 and 7 and leaves it out of the others. An item without `weeks`
runs every week. Two items in one block can take turns: the shipped Day 3
explosive block has plyo push-ups in the odd weeks and rotational wall throws
in the even ones. The weeks must be a non-empty list of whole numbers from 1 to
the program's `lengthWeeks`, with no repeats; anything else is an error naming
the path. If some week has none of a block's items, the program still loads
with a warning and that week's block is left out (the other blocks keep their
place in the day). The same exercise can appear twice in one block only when
the two items never run in the same week (disjoint `weeks`), because History,
Last time and Progress match a logged set to the first item with that exercise.
`weeks` can't be combined with `weeklyIncrease`, whose increase counts every
week of the program. Deload halving and the power-endurance changes apply to
whichever item runs that week. `weeks` can't be set inside a `noEquipment`
swap, because the swap keeps the original's weeks.

An item can have the app pick steps for each set (song) of each session with
`"drawSteps"`:

```json
{ "exercise": "jazz_drawn_steps", "sets": 2, "reps": "1 song each",
  "drawSteps": { "from": ["Charleston", "Suzie Q", "Boogie Back"], "count": [1, 3] } }
```

`from` is a list of at least two different, non-empty names (no spaces at either end), and `count` is how
many to pick for each set: a whole number, or `[min, max]`, with 1 <= min <= max <= the
number of names. The item must have `"sets"`, since each set is one song with its
own draw. Anything else is an error naming the path. Each set gets its
own draw, shown as one line per song under the item's name, on Today (also on
a combined day), on the day plans by week and on the item's log screen (each
set row, open or not, shows its own song's line): "Song 1: Suzie Q · Boogie Back",
then "Song 2: Charleston", each in the order the names are listed. The pick is
seeded from the session's date, day, the row's place in the program and the set
number, so the same date always shows the same steps (a reload, the day plan and
a combined day agree) and another date's plan shows that date's own. Nothing is
stored, so logging and History are unchanged, and editing the list changes what
a date shows. The draw belongs to its set, so when sets are cut the remaining
songs keep their own steps and numbers: finishing a part-done day with song 1
done shows only "Song 2: ...", and "Half sets today" keeps "Song 1: ...".
Before a start date is saved, the day plans count from today, so their steps
change from one day to the next; adding a break moves later dates and so
redraws them. `drawSteps` can't be set inside a `noEquipment` swap or an `injury`
stand-in, and neither inherits it. The shipped drill draws 1 to 3 of 46 steps
for each of its 2 songs.

An item whose steps are done one after the other can list them with `"steps"`:

```json
{ "exercise": "jazz_step_ladder", "sets": 1, "reps": "30s each step",
  "steps": ["Charleston", "Suzie Q", "Boogie Back"] }
```

`steps` follows the name rules of `drawSteps.from` (at least two different,
non-empty names, no spaces at either end), and the order written is the order
shown: a numbered line across the full width of the row, under the item's name
and dose, on Today and on the day plans by week ("1 Charleston · 2 Suzie Q ·
3 Boogie Back", wrapping only between steps), and a numbered list on the
item's log screen. An item can't have both `steps` and `drawSteps`. `steps`
can't be set inside a `noEquipment` swap or an `injury` stand-in, and neither
inherits it; nor does a rotated-in warm-up. The shipped step ladder lists its
12 steps this way.

An interval item (the heavy bag) can carry `"gearUpSec"`, a number of seconds
(0 or more) of break before round 1: its timer opens with a "GEAR UP" countdown
(wrap hands, gloves on), beeps 3-2-1, then round 1 starts by itself, or sooner
when Ed taps "Ready". Leave it out, or give 0, for no break. Ed can change it
on the timer's setup row (0 to 5 minutes in 15 second steps). A negative or
non-number value is an error. A "No equipment" swap never inherits it, so
shadow boxing starts straight on round 1.

An item can carry a household-kit swap, `"noEquipment"`, for days when the
kit isn't to hand. It is an object next to the item it replaces, with an
`exercise` (required: a key of `exercises`) and, optionally, `reps`,
`durationSec`, `load`, `note` and `tempo`. Whatever the swap leaves out comes
from the original item. `sets`, `restSec`, `format`, `minutes`, `rounds`,
`workSec`, `perSide`, `optional`, `weeklyIncrease` and `sameEveryWeek` always
come from the original, so setting any of them inside `noEquipment` is an
error naming the path, and so is nesting a swap. The original's `load`,
`note` and `tempo` don't carry over (they describe its kit), so write the
swap's own. A swap can't use a tested max: its exercise can't be `maxTested`,
and if the original's reps are a percentage of a tested max the swap must
give its own `reps` (for example `"6-8"`, or `"easy, ~50% effort"` for a
mini-dose). A swap can't be the item's own exercise, and it keeps the original's kind of
dose: a timed hold swaps for a hold (`durationSec`), and a reps item for a
reps item (`reps`). In a week when the warm-up rotation replaces a warm-up,
that warm-up's swap doesn't apply. The app shows the swap
on the item's exercise sheet. The shipped program gives swaps only to items
that need kit; the swap exercises are ordinary `exercises` entries with
`"evidence": "coaching practice"`.

Three optional fields let a program cope with an injured body area. The only
known area for now is `"shoulder"`; an unknown area is an error naming the
path, with a "did you mean" hint for a near miss. They are read and checked;
for now only the exercise sheet shows them (see below), and Today ignores them.

- `exercises.<id>.loads`: how much the exercise loads an area, for example
  `{ "shoulder": "avoid" }`. The level is `"avoid"` or `"caution"`; anything
  else is an error.
- `warmupRotation.swaps[].loads` (optional): the same shape, for the
  rotated-in warm-up. While that swap is in force its levels replace the
  original exercise's (the shipped "Ab raises" replacing the Pallof press is
  `{ "shoulder": "avoid" }`, so it is left out while the shoulder is flagged
  even though the Pallof press is only "caution"). A swap without `loads`
  keeps the original's levels; one with `loads` replaces them entirely, so
  `{}` leaves the rotated warm-up untagged. Errors name the path, for example
  `warmupRotation.swaps[2].loads.shoulder`.
- `injury` on an item: a stand-in per area, for example
  `{ "shoulder": { "exercise": "lying_leg_raise", "reps": "10-15" } }`. Each
  stand-in takes the fields and follows the rules of `noEquipment` above (and
  can't itself carry `noEquipment` or `injury`), and may also set `perSide`
  (true or false) to override the original item's; for example a side plank
  stand-in done on the uninjured side only sets `"perSide": false`. A
  `noEquipment` swap can't set `perSide`.
- Top-level `injurySessions`: a session per area for when the injury leaves a
  day with nothing to do, for example
  `{ "shoulder": { "name": "Shoulder-free session", "blocks": [ ... ] } }`.
  The blocks are written exactly like a day's blocks, except that their items
  can't have `noEquipment` or `injury`.

The shipped Explosive Endurance program tags the exercises that load the
shoulder (`avoid` or `caution`; the rest are untagged), gives stand-ins to the items that have one (for
example lying leg raise for the hanging leg raise, broad jumps for the
kettlebell swings) and carries a "Shoulder-free session". The data is checked
by `src/program/injuryData.test.ts`. The exercise sheet shows it: a "Your
shoulder" section on tagged exercises says what the app will do while the
shoulder is flagged and gives the stand-in's name, this week's dose and its
cues (on a row ticked "No equipment" it still describes the original
exercise, since an injury wins over the tick). The section shows only while the
shoulder is flagged on the date; untagged exercises never have it.

## Warm-up rotation

Every `warmupRotation.everyWeeks` weeks the warm-ups alternate between the
exercises as written and the swaps in `program.json` (with the shipped
program, weeks 5–8 use the swaps). A rotated-in warm-up shows its new name
with "Rotated in for <original>" and has no details sheet; its sets are
still logged under the original exercise. Every training day of a rotated
block shows a "Warm-up rotation" card listing the swaps until you tap "Got
it" (remembered per block; disabled when previewing another date with
`?date=`). History shows the name the warm-up was performed as.

## No-equipment swaps

Some exercises of Explosive Endurance have a household-items version (a loaded
backpack, a chair, a table). On Today, every such row has a **No equipment**
checkbox. Tick it before your first set and the row, its log screen, its timer
and its details sheet become the swap (for example "Backpack single-leg RDL"),
with a line "Instead of Single-leg RDL". Untick it to go back. Rows without a
swap have no checkbox, and the plan, overview and day plans always show the
program as written.

- **A tick belongs to one session.** It is saved for that date only, so the
  next session starts as written again.
- **Logging a set locks the choice.** Once an exercise has a logged set its
  checkbox is disabled (greyed out, and described to screen readers as locked
  because sets are logged) and a swapped row's "Instead of <original>" line
  adds "· sets logged". Delete that exercise's sets to unlock it.
- **Swapped sets are their own exercise.** They are logged under the swap's
  name, so History and Progress keep them apart from the real exercise, and
  "Last time" for a swap only looks at earlier sets of that swap.
- **Ticks are not exported.** The export carries the logged sets (which already
  say which exercise you did), not the ticks, so a restored log still shows the
  swaps you trained.
- A past date opened with `?date=` can be ticked to backfill; a future one can't,
  just like logging.

## Exporting your log

In Settings, "Export log as CSV" gives one row per logged set (date, week,
day, block, block type, exercise id, exercise name, performed as, set, reps,
kg, note) for any spreadsheet; `exercise_name` is the program's name and
`performed_as` the rotated-in warm-up name, if any. The file starts with a
UTF-8 byte order mark so Excel reads it correctly. The export reads what is
stored at the moment you tap the button.
"Export everything as JSON" gives the log, the weekly checks, your
settings, the max history (every max you saved, under `maxHistory`), the
combined days, the skipped optional blocks and the injuries (`injuries`, an
optional field of the same version 2; the per-date injury choices are not
exported) and the breaks from training (`breaks`, also optional) in a
versioned file (`"format": "explosive-endurance-export"`, `"version": 2`, and
`"programId"`, the catalogue id of the program the data belongs to),
plus `corruptLogBackups` if the app ever had to set aside unreadable log text,
and `importBackups` if an import ever replaced data (see below). Files are
named `<programId>-YYYY-MM-DD.csv` or `.json` (for example
`explosive-endurance-2026-11-09.json`); they download, or on
iPhone open the share sheet so you can save them to Files. Nothing is sent
anywhere.

### Importing a JSON export

Settings also has "Import from JSON", for a new phone or a cleared browser.
Choose a file made by "Export everything as JSON" and the app shows what it
holds (sessions, sets, weekly checks, the dates logged and the start date)
before changing anything. "Replace my data" then asks once more ("Yes,
replace my data"); "Cancel" leaves everything as it was.

- A file that is not an export, is not valid JSON, is a version other than 1
  or 2, has a version 2 `programId` that is not a valid program id, or has no
  readable log, check-ins or settings section is refused with a message.
  Version 1 files (from before programs had ids) are read as belonging to
  `explosive-endurance`.
- A backup that belongs to another program than the one you are using is
  refused before anything is shown or changed: "This backup is for
  "Steady Strength", but you're using "Explosive Endurance Program". Switch
  program first, then import it." (Programs are named by their display names,
  or by id if that program isn't loaded.) The preview also shows when the file was exported and how many
  sessions you have now. A file with a few unreadable sets or checks is accepted the way the
  stored data is: the readable ones are kept and the preview lists what was
  left out. Files exported before the max history was added (no `maxHistory`)
  and files with older settings versions still import.
- Importing replaces the log, weekly checks, settings, max history, combined
  days, skipped optional blocks (boxing), injuries and breaks. A file with an `injuries`
  section replaces the stored injuries (the preview says so, and warns when an
  open flag would be removed or changed); a file without one (made before
  injuries were exported) leaves them as they are, and an `injuries` section
  that cannot be read is listed as a problem and leaves them as they are.
  Undo puts the previous injuries back. Breaks work the same way: a file with
  a `breaks` section replaces the stored breaks (the preview says so, and warns
  when a stored break would be removed or changed), a file without one leaves
  them as they are, and undo puts the previous breaks back. Before
  anything is written, the current data is saved as a backup in the browser
  (key `<programId>.import-backup-<time>`), itself a complete export
  file (written compactly, with the exact stored text of each key inside). The
  next "Export everything as JSON" carries these under `importBackups`.
- **Undo:** while a backup exists, the Import card has "Undo last import". It
  puts back the newest backup (after the same two-step confirm) and keeps the
  data it replaces as a new backup first, so an undo can be undone. Only the
  3 newest backups are kept; older ones are deleted after a successful import
  or undo. (To restore from an older export instead, import its file.)
- If saving the imported data fails (for example storage is full), the app
  puts the previous data back and says so, so you never end up with half old
  and half new data. When everything was put back, that attempt's backup is
  removed again, so failed attempts do not fill the storage.
- A file with an unknown settings or max history version, or over 10 MB, is
  refused with "Nothing was changed".
- After an import or undo the in-progress check-in and retest entries are
  cleared and the app goes to Today. Known limit: if the app is open in
  another browser tab, saving Settings there can overwrite the imported
  settings; reload other tabs after an import.
- Import is turned off while previewing another date with `?date=`.

## Install on a phone and use offline

The production build includes a web manifest and a service worker
(`sw.js`, generated at build time by a small plugin in `vite.config.ts`).
Open the deployed site once while online, then add it to the home screen
(iPhone Safari: Share, then Add to Home Screen; Android Chrome: menu, then
Install app). After that first visit the app opens with no signal.

The app shell and its files come from the cache that the installed worker
version precached; page loads never overwrite it, so a patchy connection
can't leave a half-updated app behind. Every program file listed in
`programs.json` (`program.json`, `steady-strength.json`, ...) is fetched
network-first, so an edited program shows up whenever you are online; the build
reads `public/programs.json` and bakes that list of file names into `sw.js`, so
a program added to the catalogue is network-first with no other change.
`programs.json` itself stays cache-first, so it always matches the code that
reads it. A
new deploy is downloaded in the background and applied the next time the
app is opened (with one quick reload), never in the middle of a session.
The worker is only registered in production builds (`npm run build` then
`npm run preview`), not by `npm run dev`. The E2E suite blocks service
workers except in `e2e/offline.spec.ts`, which tests them.

## Deployment (GitHub Pages)

`.github/workflows/pages.yml` ("CI and Pages deploy") runs `npm ci`, the unit
tests and the build on every pull request to `main` and on every push to
`main`. Only pushes to `main` (and manual runs on `main`) go on to deploy
`dist/` to https://eatea.github.io/workout-app-2026/.

A separate `e2e` job runs in parallel with `build` on the same triggers. It
installs the pinned Playwright's Chromium (cached by Playwright version) and
runs `npm run test:e2e -- --trace retain-on-failure` with no retries. The
`deploy` job needs both `build` and `e2e`, so a failing E2E run blocks
publishing. When `e2e` fails, open the run's summary page, download the
`playwright-report` artifact (kept 7 days) and unzip it. It contains two
folders, `playwright-report/` and `test-results/`. Run
`npx playwright show-report <unzipped folder>/playwright-report` to see the
HTML report; the traces of failed tests open from that report.

One-time repository setup: **Settings -> Pages -> Source: GitHub Actions**.

## More

- [PLAN.md](PLAN.md): the implementation plan and current progress.
- [docs/mockups](docs/mockups): visual design reference (`mockups.html` and PNGs).
