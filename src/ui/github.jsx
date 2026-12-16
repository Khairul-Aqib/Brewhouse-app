// GitHub: the line at the top of the side panel about the open project, and the profile tab for your accounts.
import { useEffect, useState } from 'react';
import { ProjectBadge } from './sidebar.jsx';

const api = window.relaydesk;
export const repoName = (info, folder) => info?.repo || String(folder ?? '').split(/[\\/]/).filter(Boolean).at(-1) || '';
const counts = (info) => [
  info.changes ? `${info.changes} not committed` : 'all committed',
  info.ahead ? `${info.ahead} not uploaded` : null,
  info.behind ? `${info.behind} to download` : null,
];

// Asked again when the chat changes, when a reply ends, and every little while, as a terminal can commit too.
export function useRepo(s) {
  const [info, setInfo] = useState(null);
  const running = Boolean(s.running);
  useEffect(() => {
    let current = true;
    const look = () => api.gitInfo(s.chatId).then((found) => { if (current) setInfo(found); });
    look(); // also when the window starts out of sight
    const timer = setInterval(() => { if (!document.hidden) look(); }, 15000);
    window.addEventListener('focus', look);
    return () => { current = false; clearInterval(timer); window.removeEventListener('focus', look); };
  }, [s.chatId, s.trusted, running]);
  return info;
}

export function RepoCard({ s, info, showChanges, openGitHub }) {
  if (!s.folder || !info || info.error) return null;
  if (!info.git) return <div className="repo"><b>{repoName(info, s.folder)}</b><small>Not a Git folder</small></div>;
  const [changed, ...more] = counts(info);
  const who = info.account || (info.ssh ? 'Uses an SSH key' : 'Account not picked');
  return (
    <div className="repo">
      <b title={info.url || s.folder}>{repoName(info, s.folder)}</b>
      <small>
        <span className="branch">⎇ {info.branch}</span>
        {' · '}<button className="link" title="See the changes (Ctrl+D)" onClick={showChanges}>{changed}</button>
        {more.filter(Boolean).map((text) => <span key={text}> · {text}</span>)}
      </small>
      {info.github && <small><button className="link" title="Choose the account for this project" onClick={openGitHub}>GitHub: {who}</button></small>}
      {!info.remote && <small><button className="link" title="Add a repository" onClick={openGitHub}>Only on this PC</button></small>}
      {info.remote && !info.github && <small>On {info.host || 'another place'}</small>}
      <small>Commits as {info.commitName || 'nobody yet'}</small>
    </div>
  );
}

// One project: its account, repository address and the name on its commits.
function Project({ project, picture, accounts, saved }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const { info } = project;
  const where = !info ? 'Trust this folder to see it' : info.error ?? (!info.git ? 'Not a Git folder' : info.remote ? info.repo || info.host : 'Only on this PC');
  // Worth noticing: the repository is under another name than the account picked. Shared and team ones are like this.
  const owner = info?.github ? info.repo.split('/')[0] : '';
  const elsewhere = owner && info.account && owner.toLowerCase() !== info.account.toLowerCase();
  const usable = info?.git;
  const toggle = () => {
    setProblem('');
    if (!open) setDraft({ account: info.account, url: info.url, name: info.ownName, email: info.ownEmail });
    setOpen(!open);
  };
  const set = (key) => (e) => setDraft({ ...draft, [key]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setProblem('');
    // Only what you changed is written.
    const was = { account: info.account, url: info.url, name: info.ownName, email: info.ownEmail };
    const fields = Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== was[key]));
    const answer = await api.gitSet(project.id, fields);
    setBusy(false);
    if (answer?.error) return setProblem(answer.error);
    setOpen(false);
    saved();
  };
  return (
    <div className={open ? 'git-project open' : 'git-project'}>
      <button className="git-line" aria-expanded={open} disabled={!usable} onClick={toggle}>
        <ProjectBadge project={picture} name={project.name} id={project.id} />
        <span className="git-name"><b>{project.name}</b><small>{where}{elsewhere && <em title={`Pushes as ${info.account}`}> · owned by {owner}</em>}</small></span>
        {usable && info.changes > 0 && <span className="git-count" title="Not committed">{info.changes}</span>}
        {usable && <span className="git-branch">⎇ {info.branch}</span>}
        <span className="git-chevron" aria-hidden="true">{usable ? '›' : ''}</span>
      </button>
      {open && draft && (
        <form onSubmit={save}>
          <label>Repository address<input value={draft.url} onChange={set('url')} placeholder="https://github.com/you/project" spellCheck={false} /></label>
          <label>GitHub account
            <select value={draft.account} onChange={set('account')}>
              <option value="">Not picked</option>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
              {draft.account && !accounts.includes(draft.account) && <option value={draft.account}>{draft.account} (signed out)</option>}
            </select>
          </label>
          <label>Name on commits<input value={draft.name} onChange={set('name')} maxLength={100} placeholder={info.commitName || 'Your name'} /></label>
          <label>Email on commits<input value={draft.email} onChange={set('email')} maxLength={100} placeholder={info.commitEmail || 'you@example.com'} /></label>
          {problem && <div className="banner bad">{problem}</div>}
          <div className="row"><span className="grow muted">Only for this project. Empty uses your usual one.</span><button className="primary" disabled={busy}>Save</button></div>
        </form>
      )}
    </div>
  );
}

// An account's initial in a round badge, the same colour wherever it is shown.
const Face = ({ name }) => <span className="git-face"><ProjectBadge name={name} id={name} /></span>;

export function GitHubTab({ s }) {
  const [accounts, setAccounts] = useState(null);
  const [projects, setProjects] = useState(null);
  const [problem, setProblem] = useState('');
  const [adding, setAdding] = useState(false);
  const take = (answer) => { setAccounts(answer.accounts ?? []); setProblem(answer.error ?? ''); };
  const look = () => api.gitProjects().then((answer) => setProjects(answer.projects ?? []));
  useEffect(() => { api.githubAccounts().then(take); look(); }, []);
  const add = async () => {
    setAdding(true);
    take(await api.githubLogin());
    setAdding(false);
  };
  const remove = async (name) => take(await api.githubLogout(name));
  // By account, then those with none picked, then those with no GitHub repository.
  const groups = !projects || !accounts ? [] : [
    ...[...new Set([...accounts, ...projects.map((p) => p.info?.account).filter(Boolean)])].map((a) => [a, projects.filter((p) => p.info?.account === a)]),
    ['No account picked', projects.filter((p) => p.info?.github && !p.info.account), 'plain'],
    ['Not on GitHub', projects.filter((p) => !p.info?.github), 'plain'],
  ].filter(([, list]) => list.length);
  const uses = (name) => (projects ?? []).filter((p) => p.info?.account === name).length;
  const pictureOf = (id) => (s.projects ?? []).find((p) => p.id === id);
  return (
    <>
      <p className="muted">Pick an account and repository for each project. Git does the signing in, and nothing is uploaded from here: use <b>git push</b> in a terminal.</p>
      {problem && <div className="banner bad">{problem}</div>}
      <div className="row"><h3 className="grow">Accounts</h3>{!api.remote && <button onClick={add} disabled={adding}>{adding ? 'Waiting for GitHub…' : '+ Add account'}</button>}</div>
      {!accounts && <p className="muted">Looking for your accounts…</p>}
      {accounts && !accounts.length && !problem && <p className="muted">No GitHub account is signed in on this PC.</p>}
      {accounts?.length > 0 && (
        <div className="git-accounts">
          {accounts.map((a) => (
            <div className="git-account" key={a}>
              <Face name={a} />
              <span className="git-name"><b title={a}>{a}</b><small>{!projects ? ' ' : `${uses(a)} ${uses(a) === 1 ? 'project' : 'projects'}`}</small></span>
              {!api.remote && <button className="link" onClick={() => remove(a)}>Remove</button>}
            </div>
          ))}
        </div>
      )}
      {api.remote && <p className="muted git-note">Add or remove accounts on the laptop.</p>}
      <h3>Projects</h3>
      {!projects && <p className="muted">Looking at your projects…</p>}
      <div className="git-groups">
      {groups.map(([title, list, plain]) => (
        <section key={title}>
          <p className="git-group">{!plain && <Face name={title} />}{title}<span>{list.length}</span></p>
          <div className="git-list">
            {list.map((p) => <Project key={p.id} project={p} picture={pictureOf(p.id)} accounts={accounts} saved={look} />)}
          </div>
        </section>
      ))}
      </div>
    </>
  );
}
