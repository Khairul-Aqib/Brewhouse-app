// @Latte, @Mocha and @Matcha are shown in their own colour. It is only colour: a message still goes to the AI you picked.
const MENTION = /((?<![\w@.])@(?:latte|mocha|mat?cha)(?![\w-]))/i;

export const hasMention = (text) => MENTION.test(text);
export const mentions = (text) => text.split(MENTION).map((part, i) => (i % 2 ? <span key={i} className={`mention ${part.slice(1).toLowerCase().replace(/^macha$/, 'matcha')}`}>{part}</span> : part));
