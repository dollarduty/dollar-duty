import { useEffect, useState } from 'react';
import type { Settings } from '../../engine/prefs';
import { Docs, type DocsProps } from '../landing/docs';
import { docHref, type DocPlace, docPage, docPlace } from '../landing/docs-pages';
import { useDark } from './use-dark';

const here = () => docPlace(location.pathname, location.hash);

/** The docs at their addresses, /docs/<page>#<part>: each page has its own, and Back and Forward go between them. */
export function DocsSite({ settings }: { settings: Pick<Settings, 'appearance'> }) {
  const [dark, onToggleTheme] = useDark(settings);
  const [place, setPlace] = useState<DocsProps['place']>(() => {
    const at = here();
    return { ...at, moved: !!at.part };
  });
  useEffect(() => {
    // An address that names no page (the old help's /docs#budgeting, a mistyped one) becomes that of the page shown.
    if (location.pathname !== '/docs' || location.hash) history.replaceState(null, '', docHref(here()));
    const onPop = () => setPlace(here());
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    document.title = `${docPage(place.page).title} — Dollar Duty docs`;
  }, [place.page]);
  const onGo = (to: DocPlace) => {
    const href = docHref(to);
    if (href !== `${location.pathname}${location.hash}`) history.pushState(null, '', href);
    setPlace({ ...to, moved: true });
  };
  return <Docs place={place} onGo={onGo} dark={dark} onToggleTheme={onToggleTheme} />;
}
