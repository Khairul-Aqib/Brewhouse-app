// A reply carries a short quote of the message it answers, as the first line of what is sent. The AIs read it
// there, and the window draws it apart from your words.
import { AI, NAME } from './labels.js';

const QUOTE = /^> Replying to (Claude|Codex|Gemini|my message): (.*)\n\n([\s\S]*)$/;

export function splitQuote(text) {
  const found = text.match(QUOTE);
  if (!found) return { quote: null, rest: text };
  const [, who, words, rest] = found;
  return { quote: { name: NAME[Object.keys(AI).find((a) => AI[a] === who)] ?? 'Your message', words }, rest };
}

export function withQuote(message, text) {
  if (!message) return text;
  // Plain words: the marks that format a reply would only clutter a short quote.
  const words = splitQuote(message.text).rest.replace(/```\w*|[`*]|^#+ /gm, '').replace(/\s+/g, ' ').trim();
  return `> Replying to ${AI[message.from] ?? 'my message'}: ${words.length > 300 ? words.slice(0, 300) + '…' : words}\n\n${text}`;
}
