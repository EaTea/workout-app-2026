import type { ItemView } from "../program/schedule";
import { element } from "./dom";
import { formatStepSequence } from "./format";

/**
 * Adds an item's listed steps to `rowContent` (the row's `.item-open`) as a
 * full-width line under the name and dose, so it isn't squeezed beside a wide
 * dose. Call it after the dose is appended. It stays inside `.item-open`, so on
 * Today tapping the steps still opens the log screen. Does nothing for items
 * without steps. Used by today.ts and dayPlan.ts.
 *
 *   ┌───────────────────────────────┐
 *   │ name, details     │      dose │
 *   │ 1 Charleston · 2 Suzie Q · …  │
 *   └───────────────────────────────┘
 */
export function appendStepSequenceLine(rowContent: HTMLElement, item: Pick<ItemView, "stepSequence">): void {
  const line = formatStepSequence(item);
  if (line === undefined) return;

  rowContent.classList.add("item-open-with-steps");
  rowContent.append(element("span", "item-step-sequence", line));
}
