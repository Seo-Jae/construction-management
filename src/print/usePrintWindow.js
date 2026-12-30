import { useEffect } from 'react';

// The menu is a launcher while the real workbook lives in another window.
// Forward an explicit print command only to the current menu's own editor.
export function usePrintWindow(view, editor) {
  useEffect(() => {
    if (!editor) return;
    function print(event) {
      if (event.defaultPrevented || editor.closed ||
          document.querySelector('main[data-view]')?.dataset.view !== view) return;
      try {
        if (!editor.document.querySelector('.lw-workspace,iframe[data-erp-workbook]')) return;
      } catch {
        return; // The editor was closed or navigated to another origin.
      }
      event.preventDefault();
      editor.print();
    }
    function shortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') print(event);
    }
    window.addEventListener('erp-print-open-workbook', print);
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('erp-print-open-workbook', print);
      window.removeEventListener('keydown', shortcut);
    };
  }, [view, editor]);
}
