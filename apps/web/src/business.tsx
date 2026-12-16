import { useEffect, type MouseEvent } from 'react';
import { BUSINESSES, businessBySchema, type BusinessInfo } from '@cc/contest';
import { useConfirm } from './ui.tsx';

/*
 * Which business the user is working in (D-076). It's the first part of the address, /pamb/... or
 * /pbtb/..., so links and two open tabs work. Every page and API call follows from it. Switching
 * loads the other business from the start, so nothing from the first one stays on screen.
 */
export const business: BusinessInfo | null = businessBySchema(window.location.pathname.split('/')[1] || '');

/** The API address for the current business, e.g. /api/pamb/contests */
export const apiUrl = (path: string) => `/api/${business?.schema}${path}`;

// Set by the contest wizard and the rule editor while they hold unsaved changes
const unsaved = new Set<symbol>();
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const key = Symbol();
    unsaved.add(key);
    return () => { unsaved.delete(key); };
  }, [dirty]);
}

export function BusinessSwitch() {
  const confirm = useConfirm();
  async function go(e: MouseEvent<HTMLAnchorElement>, b: BusinessInfo) {
    if (!unsaved.size || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    if (await confirm({ title: `Switch to ${b.code} without saving?`, body: `Your unsaved changes in ${business!.code} will be lost.`, confirm: `Switch to ${b.code}` }))
      window.location.assign(`/${b.schema}/contests`);
  }
  return (
    <nav className="biz-switch" aria-label="Business">
      {BUSINESSES.map(b => b === business
        ? <span key={b.code} className="on" aria-current="true">{b.code}</span>
        : <a key={b.code} href={`/${b.schema}/contests`} title={`Switch to ${b.name}`} onClick={e => go(e, b)}>{b.code}</a>)}
    </nav>
  );
}

/** The first screen: choose a business before anything loads */
export function ChooseBusiness() {
  return (
    <>
      <header className="shell-top">
        <span className="avatar" aria-label="Signed in user">A</span>
        <span className="logo">PRU<i>Force</i></span>
      </header>
      <main className="biz-choose">
        <h1 className="page-title">Choose a business</h1>
        <p className="muted">Each business has its own contests, rules, catalogue and lists. You can switch at any time from the top of the page.</p>
        <div className="biz-cards">
          {BUSINESSES.map(b => (
            <a key={b.code} className="biz-card" href={`/${b.schema}/contests`}>
              <b>{b.code}</b>
              <span>{b.name}</span>
              <span className="muted">{b.about}</span>
              <span className="chev" aria-hidden="true">›</span>
            </a>
          ))}
        </div>
      </main>
    </>
  );
}
