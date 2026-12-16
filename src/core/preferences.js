// What the Preferences page offers, and how your picks become the words each AI is sent. Everything starts off, and
// nothing here is typed into your own writing: it is added in front of it.
export const ANSWERS = [
  { id: 'length', ask: 'How long?', options: [
    { id: 'short', label: 'Short', say: 'Keep answers short: a few lines, no long recaps.', like: 'a few lines, then stop' },
    { id: 'normal', label: 'Normal', say: 'Answer at a normal length.', like: 'the answer and the reason for it' },
    { id: 'detailed', label: 'Detailed', say: 'Give detailed answers, with the reasoning and what you checked.', like: 'the answer, why, and what was checked' },
  ] },
  { id: 'language', ask: 'How technical?', options: [
    { id: 'plain', label: 'Plain', say: 'Use plain English and no jargon.', like: '“The button saves your work now.”' },
    { id: 'some', label: 'Some terms', say: 'Use technical terms where they help, and explain the less common ones.', like: '“Save now calls the store correctly.”' },
    { id: 'technical', label: 'Technical', say: 'Be technical and precise. Assume I know the terms.', like: '“The click handler was never bound.”' },
  ] },
  { id: 'tone', ask: 'What tone?', options: [
    { id: 'friendly', label: 'Friendly', say: 'Be friendly and warm.', like: '“Good catch, that one’s fixed.”' },
    { id: 'neutral', label: 'Neutral', say: 'Keep a neutral tone.', like: '“The issue is fixed.”' },
    { id: 'straight', label: 'Straight', say: 'Be direct, with no pleasantries.', like: '“Fixed.”' },
  ] },
  { id: 'unsure', ask: 'If they are unsure?', options: [
    { id: 'ask', label: 'Ask me', say: 'When you are unsure what I mean, ask me before going on.', like: '“Which page did you mean?”' },
    { id: 'judge', label: 'Use judgment', say: 'When you are unsure, use your judgment and tell me what you assumed.', like: '“I took it you meant the home page.”' },
  ] },
];

export const ACTIONS = [
  { id: 'commit', icon: 'commit', title: 'Don’t commit unasked', sub: 'Nothing goes into git until you say.', say: 'Don’t commit unless I ask.', hear: 'You’ll hear:', like: '“Done. Want me to commit it?”' },
  { id: 'delete', icon: 'delete', title: 'Ask before deleting', sub: 'Files, branches and data.', say: 'Ask me before deleting files, branches or data.', hear: 'You’ll hear:', like: '“This removes 3 files. Go ahead?”' },
  { id: 'mockups', icon: 'mockups', title: 'Show mockups first', sub: 'For anything you will look at.', say: 'For changes to how something looks, show me mockups before building.', hear: 'You’ll see:', like: 'two or three designs to pick from' },
  { id: 'tests', icon: 'tests', title: 'Run tests when done', sub: 'Before they report back.', say: 'Run the tests before you tell me something is done.', hear: 'You’ll hear:', like: '“Fixed, and all tests pass.”' },
];

export const ROUTINES = [
  { id: 'wrapup', icon: 'wrapup', title: 'Wrap up', trigger: 'wrap up', steps: [
    'Update CONTEXT.md to match what changed in this session.', 'Add the next steps to this project’s Brewhouse board.',
    'Check the code and git changes rather than relying only on the chat.', 'Tell me what you edited.', 'Don’t commit unless I ask.',
  ] },
  { id: 'morning', icon: 'morning', title: 'Start of day', trigger: 'morning', steps: [
    'Read where we left off.', 'List the board cards waiting for me.', 'Suggest one thing to start with.',
  ] },
];

export const LIMITS = { title: 60, trigger: 40, say: 500, step: 200, steps: 12, own: 20 };

const line = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const lines = (value) => (Array.isArray(value) ? value.map((v) => line(v, LIMITS.step)).filter(Boolean).slice(0, LIMITS.steps) : []);

// Keeps only what the page can make. A ready-made card stores wording only where it differs from the original.
export function cleanSettings(value) {
  const choices = {};
  for (const q of ANSWERS) {
    const picked = value?.choices?.[q.id];
    if (q.options.some((o) => o.id === picked)) choices[q.id] = picked;
  }
  const cards = {};
  for (const card of ACTIONS) {
    const now = value?.cards?.[card.id];
    const say = line(now?.say, LIMITS.say);
    const entry = { ...(now?.on === true && { on: true }), ...(say && say !== card.say && { say }) };
    if (Object.keys(entry).length) cards[card.id] = entry;
  }
  for (const card of ROUTINES) {
    const now = value?.cards?.[card.id];
    const trigger = line(now?.trigger, LIMITS.trigger);
    const steps = lines(now?.steps);
    const entry = { ...(now?.on === true && { on: true }), ...(trigger && trigger !== card.trigger && { trigger }),
      ...(steps.length && steps.join('\n') !== card.steps.join('\n') && { steps }) };
    if (Object.keys(entry).length) cards[card.id] = entry;
  }
  const own = [];
  for (const card of Array.isArray(value?.own) ? value.own : []) {
    const id = /^own-[a-z0-9-]{1,40}$/.test(card?.id) ? card.id : null;
    const title = line(card?.title, LIMITS.title);
    if (!id || !title || own.some((c) => c.id === id) || own.length >= LIMITS.own) continue;
    if (card.kind === 'routine') {
      const trigger = line(card.trigger, LIMITS.trigger);
      const steps = lines(card.steps);
      if (trigger && steps.length) own.push({ id, kind: 'routine', title, trigger, steps, on: card.on === true });
    } else {
      const say = line(card.say, LIMITS.say);
      if (say) own.push({ id, kind: 'action', title, say, on: card.on === true });
    }
  }
  return { choices, cards, own };
}

// The whole of what is sent: your picks, the switched-on cards, then your own writing.
export function composePreferences(prefs) {
  const { choices, cards, own } = cleanSettings(prefs);
  const answers = ANSWERS.map((q) => q.options.find((o) => o.id === choices[q.id])?.say).filter(Boolean);
  const actions = [...ACTIONS.filter((c) => cards[c.id]?.on).map((c) => cards[c.id].say ?? c.say),
    ...own.filter((c) => c.kind === 'action' && c.on).map((c) => c.say)];
  const routines = [...ROUTINES.filter((c) => cards[c.id]?.on).map((c) => ({ ...c, ...cards[c.id] })), ...own.filter((c) => c.kind === 'routine' && c.on)];
  const list = (items) => items.map((item) => `- ${item}`).join('\n');
  return [
    answers.length && `How to answer:\n${list(answers)}`,
    actions.length && `Before you act:\n${list(actions)}`,
    ...routines.map((r) => `When I say "${r.trigger}":\n${r.steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`),
    typeof prefs?.text === 'string' && prefs.text,
  ].filter(Boolean).join('\n\n');
}
