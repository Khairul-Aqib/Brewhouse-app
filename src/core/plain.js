import { browserStep } from './browserTools.js';

// A step in everyday words, so you don't have to read commands. The full text stays in the steps list.
const VERBS = { Read: 'reading', Edit: 'editing', Write: 'writing', NotebookEdit: 'editing' };

export function plainStep(name, detail = '', description = '') {
  const file = String(detail).split(/[\\/]/).pop().slice(0, 40);
  if (VERBS[name]) return file ? `${VERBS[name]} ${file}` : `${VERBS[name]} a file`;
  const browsing = browserStep(name);
  if (browsing) return browsing;
  if (name === 'WebSearch') return 'searching the web';
  if (name === 'WebFetch') return 'reading a web page';
  if (name === 'Grep' || name === 'Glob') return 'searching the code';
  if (name === 'Agent' || name === 'Task') return 'working with a helper';
  const said = String(description).trim().split('\n')[0].slice(0, 60);
  if (name === 'Bash' || name === 'PowerShell') return said ? said[0].toLowerCase() + said.slice(1) : 'running a command';
  return 'working';
}
