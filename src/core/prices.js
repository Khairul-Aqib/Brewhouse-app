// List prices in dollars per million tokens, as carried by your Cache Tax and Easy Agents mods (late 2026):
// [input, output, cache read, one-hour cache write]. A model that is not listed gets no price.
const PRICES = [
  [/(fable|mythos)-5-1/, [10, 50, 0.25, 20]],
  [/(fable|mythos)-5-2/, [8, 40, 0.2, 16]],
  [/opus-5-5/, [4, 20, 0.2, 8]],
  [/opus-(5|4-[5-8])(?!-?\d)/, [5, 25, 0.5, 10]],
  [/sonnet-5-5/, [2, 10, 0.1, 4]],
  [/sonnet-5(?!-?\d)/, [2, 10, 0.2, 4]],
  [/haiku-5-5/, [0.1, 0.5, 0.01, 0.2]],
  [/haiku-4-5/, [1, 5, 0.1, 2]],
];

// Takes an id such as claude-sonnet-5-5 or a name such as "Sonnet 5.5".
export const priceOf = (model) => {
  const id = String(model ?? '').toLowerCase().replace(/[\s.]+/g, '-');
  const found = PRICES.find(([re]) => re.test(id));
  if (!found) return null;
  const [input, output, read, write] = found[1];
  return { input, output, read, write };
};
