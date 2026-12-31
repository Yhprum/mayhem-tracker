import { useEffect, useState, useSyncExternalStore } from "react";
import type { SeasonSummary } from "../lib/types";
import { findSeason, isYearReview, seasonBounds } from "../../shared/seasons";

// How long after a season closes its recap keeps calling for attention
const RECENT_MS = 14 * 24 * 60 * 60 * 1000;
// Remembers which recaps' badges have already done their job, as a
// comma-separated list of ids. Outside the view: prefix on purpose, since
// turning off remembered filters clears those and shouldn't bring a badge back.
const SEEN_KEY = "recap-badge-seen";

function readSeen(): ReadonlySet<string> {
  try {
    return new Set((localStorage.getItem(SEEN_KEY) ?? "").split(",").filter(Boolean));
  } catch {
    return new Set();
  }
}

// Shared by the navigation, which shows the badge, and the Season Recap page,
// which clears it
let seen = readSeen();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// A year in review gets a badge for as long as it is on offer, and a season for
// RECENT_MS after it closes
function earnsBadge(id: string, now: number): boolean {
  if (isYearReview(id)) return true;
  const season = findSeason(id);
  const to = season ? seasonBounds(season).to : null;
  return to != null && to <= now && now - to < RECENT_MS;
}

/** Retires a recap's badge once it has been opened. A season still running is
 * left alone, so opening its recap early doesn't cost it the badge it gets when
 * it ends. */
export function markRecapOpened(id: string) {
  if (seen.has(id) || !earnsBadge(id, Date.now())) return;
  seen = new Set(seen).add(id);
  try {
    localStorage.setItem(SEEN_KEY, [...seen].join(","));
  } catch {
    /* the badge comes back next launch, which is harmless */
  }
  for (const listener of listeners) listener();
}

/**
 * The recap the navigation should point at: the year in review while it is on
 * offer, or else a season that ended in the last couple of weeks, so long as
 * the player has games in it and hasn't opened it yet. Null the rest of the
 * time, which is most of it.
 */
export function useRecapBadge(): SeasonSummary | null {
  const [candidates, setCandidates] = useState<SeasonSummary[]>([]);
  const opened = useSyncExternalStore(subscribe, () => seen);

  useEffect(() => {
    const load = () => {
      window.api.getSeasons().then(
        (seasons) => {
          const now = Date.now();
          setCandidates(seasons.filter(({ id, games }) => games > 0 && earnsBadge(id, now)));
        },
        () => {},
      );
    };
    load();
    return window.api.onGamesUpdated(load);
  }, []);

  // The year in review is listed after the seasons, so it goes first
  return candidates.findLast(({ id }) => !opened.has(id)) ?? null;
}
