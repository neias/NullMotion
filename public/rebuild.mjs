// The MotionClone rebuild as a draft layer: one muted copy of the rebuild per section card.
// The rebuild has the film's own timeline, so the card for the section on screen shows the
// rebuild at the film's time; every other card holds one still from its section. Pure rules,
// no DOM, so they can be tested in Node.

// Seeking a playing video costs a few frames, so re-seeking it whenever it drifts makes it
// chase the film forever. A playing card is steered with its playback rate instead, and only
// seeked (slightly ahead, to cover the seek itself) when it is far off. A paused card follows
// the film exactly.
export const SEEK_DRIFT = .5, SEEK_LEAD = .08, STEER_DRIFT = .02, MAX_STEER = .5;
export const PAUSED_DRIFT = 1 / 120, STILL_DRIFT = .05;

// The still an inactive card shows: the same point the hand-built drafts loop from.
export const stillTime = section => section.start + section.length * .55;

// What one card's player should do for this frame: play or pause, where to seek (or null),
// and its playback rate.
export function rebuildAction({ active, playing, filmTime, playerTime, seeking, still }) {
  if (!active) return { play: false, seekTo: !seeking && Math.abs(playerTime - still) > STILL_DRIFT ? still : null, rate: 1 };
  const drift = filmTime - playerTime; // positive: the card is behind the film
  if (!playing) return { play: false, seekTo: !seeking && Math.abs(drift) > PAUSED_DRIFT ? filmTime : null, rate: 1 };
  if (Math.abs(drift) > SEEK_DRIFT) return { play: true, seekTo: seeking ? null : filmTime + SEEK_LEAD, rate: 1 };
  const steer = Math.abs(drift) < STEER_DRIFT ? 0 : Math.max(-MAX_STEER, Math.min(MAX_STEER, drift * 2));
  return { play: true, seekTo: null, rate: Math.round((1 + steer) * 100) / 100 };
}
