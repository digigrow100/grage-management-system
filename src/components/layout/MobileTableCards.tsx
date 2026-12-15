"use client";

import { useEffect } from "react";

/** Preserve table semantics while providing column labels to compact mobile rows. */
export function MobileTableCards() {
  useEffect(() => {
    let frame = 0;

    const update = () => {
      frame = 0;
      document.querySelectorAll<HTMLTableElement>(".app-content main table:not([data-no-mobile-cards])").forEach((table) => {
        const headers = Array.from(table.tHead?.rows[0]?.cells ?? [], (cell) => cell.textContent?.trim() ?? "");
        if (headers.length < 2) return;

        table.dataset.mobileCards = "true";
        for (const body of Array.from(table.tBodies)) {
          for (const row of Array.from(body.rows)) {
            let column = 0;
            for (const cell of Array.from(row.cells)) {
              const label = cell.colSpan === 1 ? headers[column] ?? "" : "";
              if (cell.dataset.mobileLabel !== label) cell.dataset.mobileLabel = label;
              column += cell.colSpan;
            }
          }
        }
      });
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    const observer = new MutationObserver(schedule);
    observer.observe(document.querySelector(".app-content") ?? document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
