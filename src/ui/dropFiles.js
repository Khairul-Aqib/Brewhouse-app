// Files dragged in from File Explorer (or anywhere else) onto the window are attached to the message.
import { useEffect, useState } from 'react';

// take.current is what to do with the dropped files. Returns true while files are held over the window.
export function useDropFiles(take) {
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    // Only when the message box can be seen, with no window over it.
    const ready = () => Boolean(document.querySelector('.composer')?.offsetParent) && !document.querySelector('.overlay');
    const files = (e) => e.dataTransfer?.types.includes('Files');
    const over = (e) => {
      if (!files(e)) return;
      e.preventDefault(); // otherwise the drop would try to open the file in place of Brewhouse
      const ok = ready();
      e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
      setDropping(ok);
    };
    const leave = (e) => { if (files(e) && !e.relatedTarget) setDropping(false); };
    const drop = (e) => {
      if (!files(e)) return;
      e.preventDefault();
      setDropping(false);
      if (ready()) take.current?.([...e.dataTransfer.files]);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return dropping;
}
