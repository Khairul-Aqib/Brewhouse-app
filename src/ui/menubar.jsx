// The menu bar along the top. The window decides what is in each menu.
import { useEffect, useState } from 'react';

// menus: [{ name, items: [item or null for a line] }]. item: { label, key, checked, disabled, run }
export function MenuBar({ menus, right = null }) {
  const [open, setOpen] = useState(null); // name of the open menu
  useEffect(() => {
    const press = (e) => {
      if (e.key === 'Escape') return setOpen(null);
      // The terminal needs its own Ctrl keys, and an open window should be finished first.
      // The editor takes some Ctrl keys for itself, and marks those as handled.
      if (e.defaultPrevented || !e.ctrlKey || e.altKey || e.repeat || e.target.closest?.('.terminal') || document.querySelector('.overlay')) return;
      const item = menus.flatMap((m) => m.items).find((i) => i?.key?.toUpperCase() === `CTRL+${e.shiftKey ? 'SHIFT+' : ''}${e.key.toUpperCase()}`);
      if (!item || item.disabled) return;
      e.preventDefault();
      setOpen(null);
      item.run();
    };
    const away = (e) => { if (!e.target.closest('.menubar')) setOpen(null); };
    window.addEventListener('keydown', press);
    window.addEventListener('mousedown', away);
    return () => { window.removeEventListener('keydown', press); window.removeEventListener('mousedown', away); };
  });
  return (
    <nav className="menubar">
      <div className="brand"><img src="../../assets/icon.png" alt="" />Brewhouse</div>
      {menus.map((menu) => (
        <div key={menu.name} className="menubar-menu">
          <button className={open === menu.name ? 'open' : ''} aria-haspopup="true" aria-expanded={open === menu.name}
            onClick={() => setOpen(open === menu.name ? null : menu.name)} onMouseEnter={() => { if (open) setOpen(menu.name); }}>{menu.name}</button>
          {open === menu.name && (
            <div className="dropdown" role="menu">
              {menu.items.map((item, i) => (item
                ? <button key={i} role="menuitem" disabled={item.disabled} onClick={() => { setOpen(null); item.run(); }}>
                    <span className="tick">{item.checked ? '✓' : ''}</span><span className="grow">{item.label}</span>{item.key && <kbd>{item.key}</kbd>}
                  </button>
                : <hr key={i} />))}
            </div>
          )}
        </div>
      ))}
      {right}
    </nav>
  );
}
