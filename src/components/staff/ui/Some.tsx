"use client";

import * as React from "react";

/** How many show before "עוד". */
const FIRST = 10;

/** Rows up to a limit, and one tap for the rest: a long list never makes the page long. */
export function Some<T>({ list, row }: { list: readonly T[]; row: (item: T) => React.ReactNode }) {
  const [all, setAll] = React.useState(false);
  // One or two more are shown rather than hidden behind a button.
  const shown = all || list.length <= FIRST + 2 ? list : list.slice(0, FIRST);
  return (
    <>
      {shown.map(row)}
      {shown.length < list.length && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 w-full text-start text-sm font-medium underline underline-offset-2">
          עוד {list.length - shown.length}
        </button>
      )}
    </>
  );
}
