import {
  createTimerState, describeTimer, formatClock, pauseTimer, resumeTimer, skipSegment, startTimer, tickTimer,
  type TimerEvent, type TimerPlan, type TimerSegment, type TimerState, type TimerUpdate,
} from "../timer/engine";
import type { CuePlayer } from "../timer/cues";
import { createScreenWakeLock } from "../timer/wakeLock";
import { closeOnBack } from "./backToClose";
import { element } from "./dom";
import {
  canSkipFromReveal, closeReveal, closedReveal, openReveal, revealAfterTick, type SkipReveal,
} from "./skipReveal";
import { justFinished } from "./timerFinish";
import {
  isLoggedAndUnchanged, logRowMinuteFor, minuteChipAccessibleName, minuteChipClassName, minuteChipText, phaseWordFor, repsLogButtonState, revealedSkipText,
  roundCounterText, skipButtonAccessibleName, skipButtonText, skipIsTucked, type MinuteHold,
} from "./timerText";
import type { TimerRepsAction } from "./timerSetLogging";

/**
 * Full-screen timer overlay shared by the EMOM, interval and rest timers.
 * It owns no timing logic: it feeds `Date.now()` into the pure engine
 * (timer/engine.ts) on a 250ms loop and draws whatever state comes back.
 *
 *   Today (later steps) ──openTimer(plan)──▶ overlay appended to <body>
 *        loop every 250ms ──tickTimer(now)──▶ new state ──render()──▶ DOM
 *        buttons ──start/pause/resume/skip(now)──▶ new state ──render()
 *        engine events (one batch per update) ──▶ options.onEvents (beeps and buzzes)
 *        every tap inside the overlay ──▶ options.onUserTap (unlock/resume audio)
 *   Escape / Close / Done / hashchange / Back (popstate) ──▶ close() ──▶ loop stopped, page restored
 *   finished + options.closeAfterFinishMs ──timeout──▶ autoClose() ──▶ close()
 *                                                        (countdown runs only while the page is visible)
 *                                                        └──▶ tap guard: swallows clicks for AUTO_CLOSE_TAP_GUARD_MS
 *                                                             (a tap meant for Done must not hit the screen behind)
 *   Opening pushes a same-URL history entry (backToClose.ts) so Back closes the overlay;
 *   closing any other way pops that entry again.
 *
 * Skip is tucked away: in every segment except a running gear-up, the Skip
 * slot of the controls shows "More ⋯" (see `skipIsTucked`). Tapping it opens a
 * row ABOVE the controls (absolutely positioned, so nothing is pushed around)
 * holding the real skip button and a ✕. The open/closed state lives in
 * skipReveal.ts; the 250ms loop closes the row after 5 s or on a new segment.
 *
 *        [ revealed Skip ›      ] [✕]     <- .timer-reveal, overlays the space above
 *        [ ❚❚ Pause ] [ Less ⋯  ]         <- .timer-controls (never moves)
 *
 * Optional setup row (`options.setup`): before Start, numeric steppers let the
 * user adjust the plan (e.g. rounds); each change asks the caller to rebuild
 * the plan. Once started the steppers are replaced by a read-only summary.
 *
 * The screen is kept awake (timer/wakeLock.ts) for as long as the overlay is
 * open (ready, running, paused and finished alike): requested when it opens,
 * released when it closes. A phone propped up between sets should not dim
 * just because the timer is paused.
 *
 * The dialog's accessible name is stable (`options.dialogName`), while the
 * visible title follows the plan as the steppers change it. After each
 * render, focus is moved off any control that just became disabled.
 *
 * Like the exercise sheet it lives outside #app (re-renders of Today don't
 * remove it), makes the screens behind it inert and returns focus on close.
 */

/** How often the clock display is refreshed. Time itself comes from Date.now(), so this only affects smoothness. */
const REFRESH_INTERVAL_MS = 250;

/**
 * How long after an automatic close (never a user close) clicks anywhere on the
 * page are swallowed. A user who habitually taps Done after a rest may land
 * that tap just after the overlay vanished; without the guard it would hit
 * whatever sits behind (the bottom nav, or a stepper). 600ms covers a tap
 * already on its way without making the next deliberate tap feel dead.
 */
const AUTO_CLOSE_TAP_GUARD_MS = 600;

/** Selector for things that can take keyboard focus inside the overlay. */
const FOCUSABLE = "button:not([disabled])";

/** One adjustable number on the setup row, e.g. "Rounds". */
export interface SetupField {
  /** Stable key handed back to `rebuildPlan` in the values map. */
  id: string;
  /** Used in the stepper buttons' accessible names ("Decrease rounds"); lower-case reads best. */
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Text for the value, shown on the stepper and in the locked summary, e.g. "30s" or "5 rounds". */
  format: (value: number) => string;
}

/** Lets the user tweak a plan before Start. Generic so interval and rest timers can share it. */
export interface TimerSetup {
  fields: SetupField[];
  /** Builds the plan for the current values (keyed by field id); called on every change. */
  rebuildPlan: (values: Record<string, number>) => TimerPlan;
}

/**
 * A button on the timer that acts on the current round, used to log a set
 * from an EMOM (one round is one minute, which is one set). The timer only
 * asks for the label and state and calls `onTap`; what the set is and how it
 * is saved belong to the caller (ui/timerSetLogging.ts).
 */
export interface TimerRoundAction {
  /** What the button shows while `round` is the current round, and whether it is unavailable. */
  describe(round: number): { label: string; disabled: boolean };
  /**
   * Logs the round's set. Runs inside the tap, so it may use the user gesture.
   * Returns a message when the save failed (shown under the timer), or null.
   */
  onTap(round: number): string | null;
}

/** Optional hooks for whoever opens the timer. */
export interface TimerViewOptions {
  /** Adds a button for the current round (e.g. "Log set 3"). Absent for timers that log nothing. */
  roundAction?: TimerRoundAction;

  /**
   * Reps-aware logging for an EMOM that tracks reps: a "log row" (minute, rep
   * stepper, Log button) replaces the single round button, which is then not
   * drawn even if `roundAction` is also given. Absent for timers that log
   * nothing or only a plain set (heavy bag, wall sit).
   */
  repsAction?: TimerRepsAction;

  /**
   * Accessible name of the dialog, e.g. "Heavy bag timer". Unlike the visible
   * title it never changes while the steppers rebuild the plan. Defaults to
   * the plan's initial title.
   */
  dialogName?: string;
  /**
   * Called once per engine update that produced events (segment starts,
   * finish), with all of them in order. A batch with several events means the
   * page was asleep and caught up; the caller decides how to cue it.
   */
  onEvents?: (events: TimerEvent[]) => void;
  /** Called synchronously on every tap inside the overlay (Start, Pause, Skip, steppers...): the place to unlock or resume audio, which iOS only allows from a user gesture. */
  onUserTap?: () => void;
  /** Called each time the displayed remaining seconds change while running (for the 3-2-1 countdown ticks). */
  onSecondTick?: (remainingSec: number) => void;
  /**
   * The cue player behind onEvents/onSecondTick. When given, the overlay also
   * asks it to schedule tones on the audio clock when the timer starts,
   * resumes or is skipped, and to cancel them on pause, Skip, a stepper
   * change and close, so beeps stay on time on a throttled page. It also
   * re-queues them when the audio clock and the wall clock disagree.
   */
  cues?: CuePlayer;
  /** Adjustable numbers shown before Start; locked once the timer has started. */
  setup?: TimerSetup;
  /** Called once, when the user starts the timer from its ready state (after any setup changes were made). */
  onStart?: () => void;
  /** Called once after the overlay has been closed, however it was closed. */
  onClose?: () => void;
  /**
   * Start the timer as soon as the overlay opens, instead of waiting for the
   * Start button. For a rest opened by "Log set", where the Log tap already
   * is the "go". The caller must call `openTimer` from inside that tap (the
   * browser only allows audio from a user gesture) and `onStart` runs as if
   * Start had been pressed. The setup steppers are then never shown, because
   * they are only for a timer that has not started.
   */
  startImmediately?: boolean;
  /**
   * Closes the overlay by itself this many milliseconds after the timer
   * finishes (however it finishes: running out, Skip, or catching up after
   * sleep). Used by the rest timer, where the DONE screen is only one more tap
   * before the next set; the short delay leaves time to hear the finish cue
   * and see DONE. Absent for timers whose DONE screen is a useful end marker
   * (EMOM, heavy bag, wall sit), which wait for Done. Closing by hand first
   * cancels the pending auto-close. The countdown only runs while the page is
   * visible: if the timer finishes while hidden, or the page is hidden mid-countdown,
   * it starts (again) when the page is visible. After an auto-close, clicks are swallowed
   * for AUTO_CLOSE_TAP_GUARD_MS (see `swallowClicksBriefly`).
   */
  closeAfterFinishMs?: number;
}

/** What `openTimer` gives back to the caller. */
export interface TimerHandle {
  /** Closes the overlay and stops its refresh loop. Safe to call more than once. */
  close(): void;
}

/**
 * Sets an element's text only when it differs. The timer redraws every 250ms;
 * rewriting identical text replaces the text node, which makes an aria-live
 * region (the stepper value) announce again and can drop a tap in progress.
 */
function setTextIfChanged(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * Sets an attribute only when its value differs, for the same reason as
 * `setTextIfChanged`: the 250ms loop redraws the Skip slot every pass, and
 * rewriting identical attributes is needless DOM churn (and can re-announce
 * state such as aria-expanded to a screen reader on some browsers).
 */
function setAttributeIfChanged(node: HTMLElement, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

/** Removes an attribute only when it is present; the counterpart of `setAttributeIfChanged` for attributes that should be absent. */
function removeAttributeIfPresent(node: HTMLElement, name: string): void {
  if (node.hasAttribute(name)) node.removeAttribute(name);
}

/** Fewest and most reps the log row's stepper can show. */
const MIN_STEPPER_REPS = 0;
const MAX_STEPPER_REPS = 99;

/** A 52px round-ish +/- button for the setup row. */
function stepperButton(symbol: string, accessibleName: string): HTMLButtonElement {
  const button = element("button", "timer-stepper-button", symbol);
  button.type = "button";
  button.setAttribute("aria-label", accessibleName);
  return button;
}

/**
 * Swallows every click on the page for `durationMs`, then removes itself.
 *
 * Used right after the rest overlay closes by itself (timerView.ts
 * `autoClose`). A capture listener on `document` runs before any handler on
 * the page, so stopping the click here keeps buttons, steppers and links
 * (iOS navigates links on click) from seeing it. Only "click" is blocked, so
 * scrolling and presses already in progress are unaffected. It lives outside
 * the overlay because the overlay is gone by then.
 */
function swallowClicksBriefly(durationMs: number): void {
  function swallowClick(event: Event): void {
    event.stopPropagation();
    event.preventDefault();
  }

  document.addEventListener("click", swallowClick, true);
  window.setTimeout(() => document.removeEventListener("click", swallowClick, true), durationMs);
}

/** Opens the full-screen timer for `plan`, ready to start. The caller's focused element regains focus on close. */
export function openTimer(plan: TimerPlan, options: TimerViewOptions = {}): TimerHandle {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let state: TimerState = createTimerState(plan);
  let isClosed = false;
  /** Pending auto-close timeout (see `closeAfterFinishMs`); undefined until the timer finishes, and while the page is hidden. */
  let autoCloseTimeoutId: number | undefined;
  /** True once the timer finished and an auto-close is wanted; the countdown itself only runs while the page is visible. */
  let isAutoCloseArmed = false;
  let lastRenderedWholeSecond = -1;
  /** "segmentIndex:remainingSec" of the last second reported to onSecondTick, so each second is reported once. */
  let lastReportedSecond = "";

  /** Keeps the phone from dimming while the overlay is open; requested once below, disposed on close. */
  const screenWakeLock = createScreenWakeLock();

  const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  // --- Build the static structure once; render() only updates text/classes. ---
  const overlay = element("div", "timer-view");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", options.dialogName ?? plan.title);
  overlay.tabIndex = -1;
  // More than three steppers need the compact 2-column layout (see style.css) to keep Start on screen.
  if ((options.setup?.fields.length ?? 0) > 3) overlay.classList.add("timer-view-many-steppers");

  const closeButton = element("button", "timer-close", "✕ Close");
  closeButton.type = "button";
  const title = element("h2", "timer-title", plan.title);
  const topBar = element("div", "timer-top", undefined);
  topBar.append(closeButton, title);

  const phaseWord = element("div", "timer-phase");
  phaseWord.setAttribute("aria-live", "polite");
  const ring = element("div", "timer-ring");
  const ringCaption = element("div", "timer-ring-caption", "ROUND");
  const ringNumber = element("div", "timer-ring-number");
  ring.append(ringCaption, ringNumber);
  const digits = element("div", "timer-digits");
  const roundCounter = element("div", "timer-round");
  const segmentLabel = element("div", "timer-label");

  const toggleButton = element("button", "timer-button timer-button-primary");
  toggleButton.type = "button";
  // The Skip slot: "Skip ›"/"Ready ›" when one tap is right, otherwise "More ⋯"/"Less ⋯" (see render()).
  const skipButton = element("button", "timer-button", "Skip ›");
  skipButton.type = "button";

  // The reveal row that holds the real skip button; hidden until More ⋯ is tapped. It is appended after the
  // skip slot so the revealed button is next in tab order, and drawn above the controls by CSS.
  const revealRow = element("div", "timer-reveal");
  revealRow.id = "timer-skip-reveal";
  revealRow.hidden = true;
  const revealedSkipButton = element("button", "timer-button timer-reveal-skip", "Skip ›");
  revealedSkipButton.type = "button";
  const revealCloseButton = element("button", "timer-button timer-reveal-close", "✕");
  revealCloseButton.type = "button";
  revealCloseButton.setAttribute("aria-label", "Close skip");
  revealRow.append(revealedSkipButton, revealCloseButton);
  skipButton.setAttribute("aria-controls", revealRow.id);

  /** Whether the reveal row is open (see skipReveal.ts); replaced, never mutated. */
  let skipReveal: SkipReveal = closedReveal();
  // Only timers with a round action get the log button; it sits between Start and Skip.
  const roundButton = options.roundAction === undefined || options.repsAction !== undefined ? undefined : element("button", "timer-button timer-button-log", "");
  if (roundButton !== undefined) roundButton.type = "button";

  // The reps log row (EMOM that tracks reps), laid out as:
  //
  //   Minute 3        [−]  5  [+]
  //   [        Log 5 reps        ]
  //
  // It replaces the round button. Hidden with it during the gear-up (no round to log).
  const repsAction = options.repsAction;
  const logRow = element("div", "timer-log-row");
  const logMinuteLabel = element("span", "timer-log-minute");
  const fewerRepsButton = stepperButton("−", "Fewer reps");
  const moreRepsButton = stepperButton("+", "More reps");
  const repsValueText = element("span", "timer-log-value");
  repsValueText.setAttribute("aria-live", "polite");
  const repsStepper = element("div", "timer-stepper timer-log-stepper");
  repsStepper.append(fewerRepsButton, repsValueText, moreRepsButton);
  const logRepsButton = element("button", "timer-button timer-log-button", "");
  logRepsButton.type = "button";
  logRow.append(logMinuteLabel, repsStepper, logRepsButton);
  logRow.hidden = repsAction === undefined;
  if (repsAction !== undefined) overlay.classList.add("timer-view-reps");

  // The minute chips and the total, laid out as:
  //
  //   [5] [5] [4] [·] [skip] [·] [·] [·] [·]     one chip per minute
  //   14 total
  //
  // They sit between the timer body and the log row. A chip tap picks the minute for the log row.
  const chipRow = element("div", "timer-chips");
  chipRow.setAttribute("role", "group");
  chipRow.setAttribute("aria-label", "Minutes");
  const totalText = element("div", "timer-chips-total");
  const chipStrip = element("div", "timer-chips-strip");
  chipStrip.append(chipRow);
  chipStrip.hidden = repsAction === undefined;
  /** One button per minute of the plan, in order; rebuilt only when the plan's round count changes. */
  let chipButtons: HTMLButtonElement[] = [];
  /**
   * Signature of what the chips last drew: "clockMinute:selectedMinute:totalRounds:saveCount".
   * Reading every minute's state costs a log read each, so the 250ms loop only
   * redraws the chips when this changes (a minute change, a pick, a plan
   * change, or a save).
   */
  let drawnChipSignature = "";
  /** Bumped after every save so the chips and total are redrawn even though the minute did not change. */
  let saveCount = 0;
  /**
   * The minute the log row is held on, if any (see `logRowMinuteFor`). Set by
   * a chip tap or by an unsaved stepper edit; released by a successful save of
   * that minute, by tapping the clock minute's chip, or by Start.
   *
   *   no hold --chip tap / unsaved stepper edit--> hold(minute)
   *   hold(minute) --save ok / clock chip / Start--> no hold (row follows the clock)
   *   hold(a) --tap chip b--> hold(b)
   */
  let minuteHold: MinuteHold | undefined;

  /** The minute the log row applies to: the held minute, else the clock's (see `logRowMinuteFor`). */
  let selectedMinute: number | undefined;
  /** The minute `stepperReps` was last set for; when `selectedMinute` differs, the stepper starts over from the pre-fill. */
  let stepperMinute: number | undefined;
  /** The stepper's local value: what Log would save. Kept across 250ms renders so taps on - and + are not lost. */
  let stepperReps = 0;

  // Says why a set was not saved; empty when there is nothing to say.
  const roundMessage = element("div", "timer-round-message");
  roundMessage.setAttribute("role", "status");
  const controls = element("div", "timer-controls");
  controls.append(toggleButton, ...(roundButton === undefined ? [] : [roundButton]), skipButton);
  // Where the reveal row lives decides what it covers while open. Normally it floats above the controls. On a
  // reps EMOM that spot is the Log button and stepper, and a user who tapped More by mistake would hit Skip when
  // retapping Log, so there the row hangs above the minute chips instead (over the clock, nothing tappable):
  //
  //   plain timer                     reps EMOM
  //   [ row ]  <- over the body       [ row ]  <- over the clock / target text
  //   [Pause][More]                   [chips]
  //                                   [Log row]
  //                                   [Pause][More]
  if (repsAction === undefined) controls.append(revealRow);
  else chipStrip.append(revealRow);
  // The message sits above the controls, so a failed save is seen where the button was tapped.

  const setupBox = element("div", "timer-setup");
  const setupSummary = element("div", "timer-setup-summary");
  setupBox.append(setupSummary);
  /** Current value of each setup field, keyed by id; the source of truth while the steppers are shown. */
  const setupValues: Record<string, number> = {};
  const setupValueTexts = new Map<string, HTMLElement>();
  const setupStepButtons: Array<{ field: SetupField; button: HTMLButtonElement; direction: 1 | -1 }> = [];
  const setupFields = options.setup?.fields ?? [];
  const setupSteppers = element("div", "timer-setup-steppers");
  for (const field of setupFields) {
    setupValues[field.id] = field.value;
    const decrease = stepperButton("−", `Decrease ${field.label}`);
    const increase = stepperButton("+", `Increase ${field.label}`);
    const valueText = element("span", "timer-stepper-value");
    valueText.setAttribute("aria-live", "polite");
    setupValueTexts.set(field.id, valueText);
    setupStepButtons.push({ field, button: decrease, direction: -1 }, { field, button: increase, direction: 1 });

    const row = element("div", "timer-stepper");
    row.append(decrease, valueText, increase);
    setupSteppers.append(row);
  }
  setupBox.append(setupSteppers);
  setupBox.hidden = setupFields.length === 0;

  const body = element("div", "timer-body");
  body.append(phaseWord, ring, digits, roundCounter, segmentLabel, setupBox);
  // Timers without a reps action never get the log row in their DOM.
  chipStrip.append(totalText);
  overlay.append(topBar, body, ...(repsAction === undefined ? [] : [chipStrip, logRow]), roundMessage, controls);

  // --- Behaviour ---

  /**
   * Arms the auto-close when the caller asked for one (`closeAfterFinishMs`).
   * Called by applyUpdate on the update that finishes the timer; close()
   * clears the pending timeout. The countdown only runs while the page is
   * visible (see `syncAutoCloseWithVisibility`), so Ed never comes back to a
   * screen that closed while he wasn't looking and never showed DONE:
   *
   *   finished while visible ──▶ countdown starts now
   *   finished while hidden  ──▶ armed, waits ──page visible──▶ countdown starts
   *   hidden mid-countdown   ──▶ countdown cancelled ──page visible──▶ full countdown again
   */
  function scheduleAutoClose(): void {
    if (options.closeAfterFinishMs === undefined || isAutoCloseArmed) return;
    isAutoCloseArmed = true;
    syncAutoCloseWithVisibility();
  }

  /**
   * Makes the countdown match the page's visibility: cancelled while hidden,
   * (re)started in full when visible and armed. Called when auto-close is armed
   * and on every visibilitychange. Does nothing until the timer has finished.
   */
  function syncAutoCloseWithVisibility(): void {
    if (!isAutoCloseArmed) return;

    if (document.visibilityState === "hidden") {
      window.clearTimeout(autoCloseTimeoutId);
      autoCloseTimeoutId = undefined;
    } else if (autoCloseTimeoutId === undefined) {
      autoCloseTimeoutId = window.setTimeout(autoClose, options.closeAfterFinishMs);
    }
  }

  /**
   * Handles the page being hidden or shown: catches the clock up first (a wake
   * may finish the timer), then lines the auto-close countdown up with the
   * visibility. Registered as the document's visibilitychange listener.
   */
  function handleVisibilityChange(): void {
    refreshFromClock();
    syncAutoCloseWithVisibility();
  }

  /**
   * Fires when the auto-close countdown ends: closes the overlay exactly like a
   * user close, then guards against a tap that was aimed at the (just removed)
   * Done button. Only this route installs the guard; Done, Close, Escape and
   * Back are the user's own action, so nothing stray is on its way.
   */
  function autoClose(): void {
    if (isClosed) return;
    close();
    swallowClicksBriefly(AUTO_CLOSE_TAP_GUARD_MS);
  }

  /** Stores the engine's new state, forwards its events to the caller, and redraws. */
  function applyUpdate(update: TimerUpdate): void {
    // Compare against the status before it is overwritten: only the update that finishes the timer may start the auto-close.
    const didJustFinish = justFinished(state.status, update);
    state = update.state;
    if (didJustFinish) scheduleAutoClose();
    if (update.events.length > 0) options.onEvents?.(update.events);
    render();
  }

  /** Queues the running timer's remaining tones on the audio clock; call after every start, resume or skip. */
  function scheduleCues(): void {
    options.cues?.scheduleFrom(state);
  }

  /** Moves one setup field a step (within its bounds), rebuilds the plan and shows it, still not started. */
  function changeSetupValue(field: SetupField, direction: 1 | -1): void {
    if (state.status !== "ready" || !options.setup) return;
    const next = Math.min(field.max, Math.max(field.min, (setupValues[field.id] ?? field.value) + direction * field.step));
    if (next === setupValues[field.id]) return;

    setupValues[field.id] = next;
    options.cues?.cancelScheduled();
    const newPlan = options.setup.rebuildPlan({ ...setupValues });
    title.textContent = newPlan.title;
    state = createTimerState(newPlan);
    render();
  }

  /** Draws the current engine state. Called after every state change and every loop pass. */
  function render(): void {
    const view = describeTimer(state);
    const { segment } = view;
    const isMinuteStyle = segment.phase === "minute";

    overlay.dataset.phase = segment.phase;
    overlay.dataset.status = state.status;

    const isFinished = state.status === "finished";

    // A finished timer says DONE in a neutral colour (CSS keys off data-status), not the last segment's WORK/REST.
    phaseWord.textContent = phaseWordFor(segment.phase, isFinished);
    phaseWord.hidden = isMinuteStyle && !isFinished;
    ring.hidden = !isMinuteStyle || isFinished;
    // A single-segment plan (a plain rest) has no rounds worth counting.
    // The gear-up still shows its line ("Round 1 starts after the countdown"), even before a one-round plan.
    roundCounter.hidden = isMinuteStyle || (view.totalRounds === 1 && segment.phase !== "gearUp");

    ringNumber.replaceChildren(String(view.round), element("span", "timer-ring-total", `/${view.totalRounds}`));
    roundCounter.textContent = roundCounterText(segment.phase, view.round, view.totalRounds);
    digits.textContent = formatClock(view.remainingSec);
    segmentLabel.textContent = segment.label;

    // With reduced motion the ring only moves when the displayed second changes, rather than continuously.
    if (!prefersReducedMotion || view.remainingSec !== lastRenderedWholeSecond) {
      ring.style.setProperty("--progress", `${(view.segmentProgress * 100).toFixed(1)}%`);
    }
    lastRenderedWholeSecond = view.remainingSec;

    if (state.status === "running") {
      const secondKey = `${view.segmentIndex}:${view.remainingSec}`;
      if (secondKey !== lastReportedSecond) {
        lastReportedSecond = secondKey;
        options.onSecondTick?.(view.remainingSec);
      }
    }

    // Steppers while ready; afterwards only the read-only summary ("Work 30s · Rest 30s · 5 rounds").
    const isEditable = state.status === "ready";
    setupSummary.textContent = setupFields.map((field) => field.format(setupValues[field.id] ?? field.value)).join(" · ");
    setupSummary.hidden = isEditable;
    setupSteppers.hidden = !isEditable;
    for (const field of setupFields) {
      const value = setupValues[field.id] ?? field.value;
      const text = setupValueTexts.get(field.id);
      if (text) text.textContent = field.format(value);
    }
    for (const { field, button, direction } of setupStepButtons) {
      const value = setupValues[field.id] ?? field.value;
      button.disabled = direction === 1 ? value >= field.max : value <= field.min;
    }

    toggleButton.textContent =
      state.status === "ready" ? "Start" : state.status === "running" ? "❚❚ Pause" : state.status === "paused" ? "▶ Resume" : "Done";
    renderSkipSlot(segment, view.segmentIndex);

    // The gear-up break comes before round 1 and has no round of its own to log.
    const hasLoggableRound = options.roundAction !== undefined && segment.round !== undefined && segment.phase !== "gearUp";
    if (roundButton !== undefined && options.roundAction !== undefined) {
      // Hidden, not just blank, during the gear-up break: an empty enabled button would be focusable and unnamed.
      roundButton.hidden = !hasLoggableRound;
      if (hasLoggableRound) {
        const roundState = options.roundAction.describe(segment.round!);
        roundButton.textContent = roundState.label;
        // Not disabled once logged: a disabled button drops focus, so a keyboard user would land on Pause.
        roundButton.disabled = roundState.disabled;
      }
    }

    renderLogRow(hasLoggableMinute(segment), segment.round, view.totalRounds);

    moveFocusOffDisabledControl();
  }

  /**
   * Draws the Skip slot and the reveal row. Called by render() on every pass.
   * Closes the row first when time or the clock's position say so (5 s, a new
   * segment) or when there is nothing to skip (ready, finished). Then:
   *
   *   running gear-up      slot = "Ready ›" (one tap, aria-label "Ready, start round 1")
   *   any other segment    slot = "More ⋯" / "Less ⋯" (row open), row = revealed skip + ✕
   */
  function renderSkipSlot(segment: TimerSegment, segmentIndex: number): void {
    const canSkip = state.status === "running" || state.status === "paused";
    const isTucked = skipIsTucked(segment.phase, state.status);

    // A row can only stay open where there is something tucked to reveal: a row opened in a paused gear-up
    // must not wait around and reappear after Resume turns the slot into the one-tap "Ready ›" and back.
    skipReveal = canSkip && isTucked ? revealAfterTick(skipReveal, Date.now(), segmentIndex) : closeReveal();
    const isRowShown = skipReveal.isOpen && isTucked;

    if (isTucked) {
      setTextIfChanged(skipButton, skipReveal.isOpen ? "Less ⋯" : "More ⋯");
      removeAttributeIfPresent(skipButton, "aria-label");
      setAttributeIfChanged(skipButton, "aria-expanded", String(isRowShown));
      setAttributeIfChanged(skipButton, "aria-controls", revealRow.id);

      const plan = state.plan;
      const isLastSegment = segmentIndex === plan.segments.length - 1;
      const isLoneRest = plan.segments.length === 1 && segment.phase === "rest";
      setTextIfChanged(revealedSkipButton, revealedSkipText(segment, isLastSegment, isLoneRest));
    } else {
      // The running gear-up keeps its one-tap "Ready ›": it starts the workout, nothing is thrown away.
      setTextIfChanged(skipButton, skipButtonText(segment.phase, state.status));
      const skipName = skipButtonAccessibleName(segment.phase, state.status);
      if (skipName) setAttributeIfChanged(skipButton, "aria-label", skipName);
      else removeAttributeIfPresent(skipButton, "aria-label");
      removeAttributeIfPresent(skipButton, "aria-expanded");
      removeAttributeIfPresent(skipButton, "aria-controls");
    }
    skipButton.disabled = state.status === "ready" || state.status === "finished";

    // A row that closes under the keyboard focus hands the focus back to the slot instead of dropping it.
    if (!isRowShown && revealRow.contains(document.activeElement)) skipButton.focus();
    revealRow.hidden = !isRowShown;
  }

  /** True when the timer is in a segment whose minute the reps log row can log (not the gear-up, and a round exists). */
  function hasLoggableMinute(segment: { round?: number; phase: string }): boolean {
    return repsAction !== undefined && segment.round !== undefined && segment.phase !== "gearUp";
  }

  /**
   * Draws the reps log row for the selected minute. The stepper value is only
   * reset to the pre-fill (or the saved reps) when the minute changes or a
   * save just happened (`stepperMinute` cleared), never on a plain 250ms
   * render, or taps on - and + would be lost.
   */
  function renderLogRow(isLoggable: boolean, clockMinute: number | undefined, totalMinutes: number): void {
    if (repsAction === undefined) return;
    logRow.hidden = !isLoggable;
    chipStrip.hidden = !isLoggable;
    if (!isLoggable || clockMinute === undefined) return;

    selectedMinute = logRowMinuteFor(clockMinute, minuteHold);

    const minuteState = repsAction.describeMinute(selectedMinute);
    if (stepperMinute !== selectedMinute) {
      stepperReps = minuteState.reps ?? 0;
      stepperMinute = selectedMinute;
    }

    const isBlocked = minuteState.status === "blocked";
    const buttonState = repsLogButtonState(minuteState, stepperReps);

    setTextIfChanged(logMinuteLabel, `Minute ${selectedMinute}`);
    setTextIfChanged(repsValueText, String(stepperReps)); // aria-live: rewriting the same text would be announced again
    setTextIfChanged(logRepsButton, buttonState.label);
    // A logged-and-equal minute stays enabled (focus stays put); tapping it saves nothing.
    logRepsButton.disabled = buttonState.disabled;
    logRepsButton.classList.toggle("timer-log-button-logged", buttonState.isAlreadyLogged);
    fewerRepsButton.disabled = isBlocked || stepperReps <= MIN_STEPPER_REPS;
    moreRepsButton.disabled = isBlocked || stepperReps >= MAX_STEPPER_REPS;

    renderChips(clockMinute, selectedMinute, totalMinutes);
  }

  /**
   * Draws the minute chips and the total, but only when something they show
   * could have changed (see `drawnChipSignature`), not on every 250ms render.
   */
  function renderChips(clockMinute: number, selected: number, totalMinutes: number): void {
    if (repsAction === undefined) return;

    const signature = `${clockMinute}:${selected}:${totalMinutes}:${saveCount}`;
    if (signature === drawnChipSignature) return;
    drawnChipSignature = signature;

    // Only a different number of minutes (the plan was rebuilt) needs new buttons.
    if (chipButtons.length !== totalMinutes) {
      chipButtons = Array.from({ length: totalMinutes }, (_unused, index) => {
        const minute = index + 1;
        const chip = element("button", "timer-chip");
        chip.type = "button";
        chip.addEventListener("click", () => handleChipTap(minute));
        return chip;
      });
      chipRow.replaceChildren(...chipButtons);
    }

    chipButtons.forEach((chip, index) => {
      const minute = index + 1;
      const minuteState = repsAction.describeMinute(minute);
      setTextIfChanged(chip, minuteChipText(minuteState));
      chip.className = minuteChipClassName(minuteState, minute === selected, minute === clockMinute);
      chip.setAttribute("aria-label", minuteChipAccessibleName(minuteState));
      chip.setAttribute("aria-pressed", String(minute === selected));
    });

    const loggedTotal = repsAction.loggedTotal();
    setTextIfChanged(totalText, `${loggedTotal} total`);
    totalText.hidden = loggedTotal === 0;
  }

  /**
   * A chip was tapped: the log row now applies to that minute (its stepper
   * starts from the saved reps or the pre-fill) and is held there until that
   * minute is saved or another chip is tapped. Tapping the chip of the clock's
   * current minute releases the hold instead, so the row follows the clock.
   * Works before Start too, so minutes can be filled in without the clock.
   */
  function handleChipTap(minute: number): void {
    options.onUserTap?.();
    const clockMinute = state.plan.segments[state.segmentIndex]?.round;
    if (clockMinute === undefined) return;

    minuteHold = minute === clockMinute ? undefined : { minute, reason: "chip" };
    roundMessage.textContent = "";
    render();
  }

  /**
   * Moves the stepper one rep (within 0..99) for the selected minute and
   * redraws; saves nothing until Log is tapped. A value that differs from the
   * minute's saved or pre-fill reps is an unsaved edit, so the row is held on
   * that minute (the beep must not throw it away); stepping back to the saved
   * value drops a hold that only the edit created.
   */
  function handleRepsStep(direction: 1 | -1): void {
    options.onUserTap?.();
    stepperReps = Math.min(MAX_STEPPER_REPS, Math.max(MIN_STEPPER_REPS, stepperReps + direction));

    if (repsAction !== undefined && selectedMinute !== undefined) {
      const isEdited = stepperReps !== (repsAction.describeMinute(selectedMinute).reps ?? 0);
      if (isEdited && minuteHold === undefined) minuteHold = { minute: selectedMinute, reason: "edit" };
      if (!isEdited && minuteHold?.reason === "edit") minuteHold = undefined;
    }
    render();
  }

  /**
   * Log / Update tapped: saves the stepper's reps for the selected minute (an
   * edit when the minute is already logged). Tapping "Logged ✓" with an
   * unchanged value saves nothing. A save error shows in the status line.
   * After a successful save the hold is released and the stepper starts over
   * from what describeMinute reports for the (clock) minute.
   */
  function handleLogRepsTap(): void {
    options.onUserTap?.();
    if (repsAction === undefined || selectedMinute === undefined) return;

    const minuteState = repsAction.describeMinute(selectedMinute);
    const isUnchanged = isLoggedAndUnchanged(minuteState, stepperReps);
    if (minuteState.status === "blocked" || isUnchanged) return;

    const errorMessage = repsAction.saveReps(selectedMinute, stepperReps);
    roundMessage.textContent = errorMessage ?? "";
    // A saved minute is done: the row goes back to the clock minute (a failed save keeps the hold and the value).
    if (errorMessage === null) {
      minuteHold = undefined;
      stepperMinute = undefined;
    }
    saveCount += 1; // the chips and the total re-read the log
    render();
  }

  /**
   * If the focused control inside the overlay has just become disabled (the
   * last round was reached, a stepper hit its limit, Skip lost its target),
   * focus would be lost to the page. Move it to the opposite stepper of the
   * same field when that is enabled, otherwise to the primary button.
   * Called at the end of every render.
   */
  function moveFocusOffDisabledControl(): void {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLButtonElement) || !focused.disabled || !overlay.contains(focused)) return;

    // The reps stepper: a - at 0 (or + at 99) hands focus to its opposite button.
    if (focused === fewerRepsButton && !moreRepsButton.disabled) return moreRepsButton.focus();
    if (focused === moreRepsButton && !fewerRepsButton.disabled) return fewerRepsButton.focus();

    const stepped = setupStepButtons.find((entry) => entry.button === focused);
    const opposite = stepped
      ? setupStepButtons.find((entry) => entry.field === stepped.field && entry.direction !== stepped.direction)
      : undefined;

    (opposite && !opposite.button.disabled ? opposite.button : toggleButton).focus();
  }

  /**
   * The Skip slot was tapped. In a tucked segment it opens or closes the reveal
   * row (focus stays on the slot); during a running gear-up it is "Ready ›" and
   * skips at once.
   */
  function handleSkipSlotTap(): void {
    const segment = state.plan.segments[state.segmentIndex];
    if (segment === undefined || !skipIsTucked(segment.phase, state.status)) {
      handleSkip();
      return;
    }

    skipReveal = skipReveal.isOpen ? closeReveal() : openReveal(Date.now(), state.segmentIndex);
    render();
  }

  /**
   * The revealed skip button was tapped. First catches the clock up to now,
   * because the 250ms loop may not have run since a segment boundary: a tap
   * just after minute 2 began must not skip minute 2 on the strength of a row
   * the user opened in minute 1 (the catch-up re-renders and closes the row
   * via `revealAfterTick` when the segment changed). Then ignores the tap
   * unless the row is still open for the current segment and past the 300 ms
   * guard (a thumb on its way to Log); otherwise skips and closes the row.
   */
  function handleRevealedSkipTap(): void {
    const now = Date.now();
    applyUpdate(tickTimer(state, now));

    const isOpenForCurrentSegment = skipReveal.isOpen && skipReveal.segmentIndex === state.segmentIndex;
    if (!isOpenForCurrentSegment || !canSkipFromReveal(skipReveal, now)) return;

    skipReveal = closeReveal();
    handleSkip();
  }

  /** ✕ on the reveal row: closes it without skipping; focus goes back to the slot (render() does it). */
  function handleRevealClose(): void {
    skipReveal = closeReveal();
    render();
  }

  /** The big button: start, pause, resume, or (when finished) close, depending on the state. */
  function handleToggle(): void {
    const now = Date.now();
    if (state.status === "ready") {
      // A chip picked before Start must not carry into minute 1.
      minuteHold = undefined;
      stepperMinute = undefined;
      applyUpdate(startTimer(state, now));
      options.onStart?.();
      scheduleCues();
    } else if (state.status === "running") {
      // Catch-up events inside pauseTimer are de-duplicated against the still-scheduled tones, then those are cancelled.
      applyUpdate(pauseTimer(state, now));
      options.cues?.cancelScheduled();
    } else if (state.status === "paused") {
      applyUpdate(resumeTimer(state, now));
      scheduleCues();
    } else close();
  }

  /**
   * Skip: first catch up to now (so boundaries the audio clock already
   * sounded are not replayed), then cancel the schedule, then jump, so the
   * new segment's start cue plays normally, then schedule from the new spot.
   */
  function handleSkip(): void {
    const now = Date.now();
    applyUpdate(tickTimer(state, now));
    options.cues?.cancelScheduled();
    applyUpdate(skipSegment(state, now));
    scheduleCues();
  }

  /**
   * Advances the clock; also run when the page becomes visible again and when
   * the audio context changes state, so a sleeping or interrupted phone
   * catches up at once. If the audio clock can't be trusted any more (context
   * stopped, or drifted from the wall clock), the queued tones are cancelled
   * first, so the catch-up plays the latest cue once through the tick path,
   * and the rest of the plan is queued again afterwards.
   */
  function refreshFromClock(): void {
    const mustReschedule = state.status === "running" && options.cues?.isScheduleStale() === true;
    if (mustReschedule) options.cues?.cancelScheduled();

    applyUpdate(tickTimer(state, Date.now()));
    if (mustReschedule) scheduleCues();
  }

  /** Escape closes; Tab stays inside the overlay. */
  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      close();
      return;
    }
    if (event.key !== "Tab") return;

    // A hidden reveal row (or hidden log row) must not count as the first or last stop.
    const focusable = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((control) => control.closest("[hidden]") === null);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Everything behind the overlay is made inert and the body frozen, as in the exercise sheet.
  const backgroundRegions = Array.from(document.querySelectorAll<HTMLElement>("#app > main, #app > nav"));
  const previousBodyOverflow = document.body.style.overflow;
  for (const region of backgroundRegions) {
    region.inert = true;
  }
  document.body.style.overflow = "hidden";

  /** Lets the Back button close the overlay; released in close(). Declared before close() runs, so close() may use it. */
  const backToClose = closeOnBack(window.history, window, () => close());

  const refreshLoopId = window.setInterval(refreshFromClock, REFRESH_INTERVAL_MS);
  /** iOS suspends or interrupts the audio context on lock or a call; re-check the schedule when that changes. */
  const stopWatchingAudioState = options.cues?.onAudioStateChange(refreshFromClock);

  /** Stops the loop, removes listeners and the overlay, restores the page, returns focus, then tells the caller. */
  function close(): void {
    if (isClosed) return;
    isClosed = true;

    window.clearInterval(refreshLoopId);
    window.clearTimeout(autoCloseTimeoutId);
    screenWakeLock.dispose();
    options.cues?.cancelScheduled();
    stopWatchingAudioState?.();
    document.removeEventListener("keydown", handleKeydown);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("hashchange", close);
    backToClose.release();
    for (const region of backgroundRegions) {
      region.inert = false;
    }
    document.body.style.overflow = previousBodyOverflow;
    overlay.remove();
    if (opener?.isConnected) {
      opener.focus();
    }
    options.onClose?.();
  }

  for (const stepButton of setupStepButtons) {
    stepButton.button.addEventListener("click", () => changeSetupValue(stepButton.field, stepButton.direction));
  }
  // Any tap in the overlay counts as the user gesture that keeps audio alive (resumed if the OS interrupted it).
  // Capture phase, so the audio is unlocked before the button's own handler schedules tones on it.
  overlay.addEventListener("click", () => options.onUserTap?.(), true);
  closeButton.addEventListener("click", close);
  /**
   * "Log set N" tapped: logs the set for the round the timer is in (EMOM: one
   * round per minute; intervals: the work round, or the rest after it). The
   * gear-up break has no round, so a tap there saves nothing. The timer keeps
   * running; only the button changes.
   */
  function handleRoundTap(): void {
    options.onUserTap?.();
    const segment = state.plan.segments[state.segmentIndex];
    if (options.roundAction === undefined || segment?.round === undefined || segment.phase === "gearUp") return;
    const errorMessage = options.roundAction.onTap(segment.round);
    roundMessage.textContent = errorMessage ?? "";
    render();
  }

  toggleButton.addEventListener("click", handleToggle);
  skipButton.addEventListener("click", handleSkipSlotTap);
  revealedSkipButton.addEventListener("click", handleRevealedSkipTap);
  revealCloseButton.addEventListener("click", handleRevealClose);
  roundButton?.addEventListener("click", handleRoundTap);
  fewerRepsButton.addEventListener("click", () => handleRepsStep(-1));
  moreRepsButton.addEventListener("click", () => handleRepsStep(1));
  logRepsButton.addEventListener("click", handleLogRepsTap);
  document.addEventListener("keydown", handleKeydown);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("hashchange", close);

  render();
  screenWakeLock.setWanted(true);
  document.body.append(overlay);
  toggleButton.focus();

  if (options.startImmediately) {
    applyUpdate(startTimer(state, Date.now()));
    options.onStart?.();
    scheduleCues();
  }

  return { close };
}
