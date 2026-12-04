import { useEffect, useState } from 'react';

export type Page =
  | { name: 'home' }
  | { name: 'route'; id: string }
  | { name: 'spot'; id: string }
  | { name: 'tour'; id: string }
  | { name: 'settings' };

export function parseHash(hash: string): Page {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'route' && parts[1]) return { name: 'route', id: parts[1] };
  if (parts[0] === 'spot' && parts[1]) return { name: 'spot', id: parts[1] };
  if (parts[0] === 'tour' && parts[1]) return { name: 'tour', id: parts[1] };
  if (parts[0] === 'settings') return { name: 'settings' };
  return { name: 'home' };
}

export function href(page: Page): string {
  switch (page.name) {
    case 'home':
      return '#/';
    case 'settings':
      return '#/settings';
    default:
      return `#/${page.name}/${encodeURIComponent(page.id)}`;
  }
}

export function go(page: Page, replace = false): void {
  const h = href(page);
  if (replace) history.replaceState(null, '', h);
  else location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export function usePage(): Page {
  const [page, setPage] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => {
      setPage(parseHash(location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return page;
}
