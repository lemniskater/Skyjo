"use client";

import { useEffect, useRef, useState } from "react";
import type { PublicSlot } from "@/lib/engine";

/** Skyjo's own colour ladder, from "keep it" blue to "get rid of it" red. */
export function tone(v: number): string {
  if (v === -2) return "vn2";
  if (v === -1) return "vn1";
  if (v === 0) return "vz";
  if (v <= 4) return "vlow";
  if (v <= 8) return "vmid";
  return "vhigh";
}

export function Card({
  value,
  faceUp = true,
  className = "",
}: {
  value?: number;
  faceUp?: boolean;
  className?: string;
}) {
  if (!faceUp || value === undefined) {
    return <div className={`card down ${className}`} aria-label="Face-down card" />;
  }
  return (
    <div className={`card ${tone(value)} ${className}`} aria-label={`${value}`}>
      {value}
    </div>
  );
}

interface GhostCard {
  index: number;
  value: number;
  key: string;
}

export function PlayerGrid({
  grid,
  canPick,
  onPick,
}: {
  grid: PublicSlot[];
  canPick?: (index: number, slot: PublicSlot) => boolean;
  onPick?: (index: number) => void;
}) {
  const previous = useRef<PublicSlot[]>(grid);
  const [ghosts, setGhosts] = useState<GhostCard[]>([]);

  // When three of a kind leaves the grid, hold on to the cards for a beat
  // so the clear actually reads as a moment rather than a pop.
  useEffect(() => {
    const leaving: GhostCard[] = [];
    grid.forEach((slot, index) => {
      const before = previous.current[index];
      if (slot === null && before && "v" in before) {
        leaving.push({ index, value: before.v, key: `${index}-${Date.now()}` });
      }
    });
    previous.current = grid;
    if (leaving.length === 0) return;

    setGhosts((current) => [...current, ...leaving]);
    const keys = new Set(leaving.map((g) => g.key));
    const timer = setTimeout(
      () => setGhosts((current) => current.filter((g) => !keys.has(g.key))),
      640,
    );
    return () => clearTimeout(timer);
  }, [grid]);

  return (
    <div className="grid">
      {grid.map((slot, index) => {
        const ghost = ghosts.find((g) => g.index === index);
        const pickable = Boolean(canPick?.(index, slot));
        const faceUp = slot !== null && "v" in slot;
        const label = slot === null ? "Cleared space" : faceUp ? `${(slot as { v: number }).v}` : "Face-down card";

        return (
          <div className="cell" key={index}>
            {slot === null ? (
              <div className="card empty" aria-label="Cleared space" />
            ) : pickable ? (
              <button
                type="button"
                className={`card pick ${faceUp ? tone((slot as { v: number }).v) : "down"}`}
                onClick={() => onPick?.(index)}
                aria-label={`Choose ${label}`}
              >
                {faceUp ? (slot as { v: number }).v : ""}
              </button>
            ) : (
              <Card value={faceUp ? (slot as { v: number }).v : undefined} faceUp={faceUp} />
            )}

            {ghost && <div className={`card clearing ${tone(ghost.value)}`}>{ghost.value}</div>}
          </div>
        );
      })}
    </div>
  );
}
