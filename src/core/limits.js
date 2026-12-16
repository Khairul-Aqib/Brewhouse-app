// How much of each limit is used, as [label, percent, when it resets in seconds or null], for the PC and the phone.
// Claude's figures are kept as numbers. Codex and Gemini say theirs in the words of their sign-in check.
export function usageLimits(agent, claude, check) {
  if (agent === 'claude') {
    return [['5 hour limit', claude?.five], ['7 day limit', claude?.seven]]
      .filter(([, limit]) => typeof limit?.percent === 'number').map(([label, limit]) => [label, limit.percent, limit.resets ?? null]);
  }
  return [...(check ?? '').matchAll(/^(.+ limit|Limit): (\d+)% used(?:, resets (\S+))?$/gm)].map((m) => [m[1], Number(m[2]), seconds(m[3])]);
}

// Whether a run failed because a usage limit was reached, going by the words each app uses.
export const isLimitError = (error) => /rate.?limit|usage.?limit|quota|resource.?exhausted/i.test(error ?? '');

// The used-up limit that resets last, since all of them must reset. Null when none is known to be used up.
export function usedUp(limits, now = Date.now()) {
  const full = limits.filter(([, percent, resets]) => percent >= 99 && resets * 1000 > now).sort((a, b) => b[2] - a[2])[0];
  return full ? { label: full[0], resets: full[2] } : null;
}

// A time as the apps give it, "2026-12-18T07:22:27Z" or a number of seconds, as seconds.
export function seconds(value) {
  const at = typeof value === 'number' ? value : /^\d+$/.test(value ?? '') ? Number(value) : Date.parse(value ?? '') / 1000;
  return Number.isFinite(at) && at > 0 ? Math.round(at) : null;
}

// Claude's /usage says "resets Dec 11, 1:40pm", "resets Dec 15, 1am" or only a time, in this computer's time.
export function resetTime(words, now = Date.now()) {
  const found = /resets (?:at )?(?:([A-Z][a-z]{2}) (\d{1,2}),? (?:at )?)?(\d{1,2})(?::(\d{2}))?\s?([ap]m)/.exec(words);
  if (!found) return null;
  const [, month, day, hour, minute = 0, half] = found;
  const at = new Date(now);
  if (month) at.setMonth('JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(month) / 3, Number(day));
  at.setHours((Number(hour) % 12) + (half === 'pm' ? 12 : 0), Number(minute), 0, 0);
  // No year or day is given, so a time well behind us is the next one.
  if (month && at.getTime() < now - 2 * 86400000) at.setFullYear(at.getFullYear() + 1);
  if (!month && at.getTime() < now) at.setDate(at.getDate() + 1);
  return Math.round(at.getTime() / 1000);
}

// "Resets in 3h 12m" within a day, otherwise the day and time. Nothing once that time has passed.
export function resetText(at, now = Date.now()) {
  const left = at ? at * 1000 - now : 0;
  if (left <= 0) return '';
  const minutes = Math.ceil(left / 60000);
  if (minutes < 60) return `Resets in ${minutes}m`;
  if (minutes < 24 * 60) return `Resets in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `Resets ${new Date(at * 1000).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`;
}
