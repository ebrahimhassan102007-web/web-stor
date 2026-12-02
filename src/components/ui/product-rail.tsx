import type { ReactNode } from "react";
import { Reveal } from "@/components/reveal";

/**
 * One list that lays out differently by viewport, not two lists in the DOM:
 * on phones it is a snap-scrolling rail (the Amazon-style swipe), from 640px up
 * it becomes the normal responsive grid. Keeping a single DOM matters because
 * every card is a client component with its own state (saved, compared, quick
 * view) — rendering it twice would double that state and the markup.
 *
 * The whole rail fades/rises once when it reaches the viewport (one calm
 * entrance for the row, never per-card choreography), and nothing about the
 * scroll container changes, so touch swiping keeps native momentum + snapping.
 */
export function ProductRail({
  items,
  label,
  itemClassName = "",
}: {
  items: ReactNode[];
  /** Accessible name for the rail (the visible section title is the label). */
  label?: string;
  itemClassName?: string;
}) {
  return (
    <Reveal>
      <ul
        aria-label={label}
        tabIndex={0}
        className="rail-track -mx-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 pb-1.5 sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:gap-4 sm:overflow-x-visible sm:px-0 sm:pb-0 lg:grid-cols-3 xl:grid-cols-4"
      >
        {items.map((item, index) => (
          <li
            key={index}
            className={`w-[45%] min-w-0 max-w-[12.5rem] shrink-0 snap-start sm:w-auto sm:max-w-none ${itemClassName}`}
          >
            {item}
          </li>
        ))}
      </ul>
    </Reveal>
  );
}
