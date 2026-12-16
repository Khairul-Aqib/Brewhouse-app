// A step in everyday words, for the PC and the phone. The exact tool and command stay one click away.
export function stepWords(step) {
  const [, tool, detail = ''] = /^([\w .-]{1,40}): ([\s\S]*)$/.exec(step.text) ?? [];
  if (!tool) return step.text;
  const now = step.status === 'waiting';
  const say = (running, done) => (now ? running : done);
  const file = detail.split(', ')[0].split(/[\\/]/).pop().slice(0, 60);
  const more = tool === 'File change' && detail.includes(', ') ? ' and more' : '';
  // A pasted picture is saved under a long random name.
  if (/^(read|view)/i.test(tool) && /^[0-9a-f-]{36}\.(png|jpe?g|gif|webp)$/i.test(file)) return say('Looking at your picture', 'Looked at your picture');
  if (/^(read|view)/i.test(tool)) return say(`Reading ${file}`, `Read ${file}`);
  if (/^(edit|notebookedit|file change|replace)/i.test(tool)) return say(`Changing ${file}${more}`, `Changed ${file}${more}`);
  if (/^write/i.test(tool)) return say(`Writing ${file}`, `Wrote ${file}`);
  if (/^(websearch|search_web)/i.test(tool)) return say('Searching the web', 'Searched the web');
  if (/^(webfetch|read_url)/i.test(tool)) return say('Reading a web page', 'Read a web page');
  if (/grep|glob|search|find/i.test(tool)) return say('Searching the code', 'Searched the code');
  if (/^(agent|task)$/i.test(tool)) return say('Working with a helper', 'Worked with a helper');
  if (/^(bash|powershell|command|run_)/i.test(tool)) {
    const said = step.plain && step.plain !== 'running a command' ? step.plain : null; // what the AI said it is for
    return said ? said[0].toUpperCase() + said.slice(1) : say('Running a command', 'Ran a command');
  }
  return step.text;
}
