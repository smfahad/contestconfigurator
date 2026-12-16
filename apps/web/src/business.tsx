import { BUSINESSES, businessBySchema, type BusinessInfo, type ContestScope } from '@cc/contest';

/*
 * Which business the user is working in (D-076). It's the first part of the address, /pamb/... or
 * /pbtb/..., so links and two open tabs work. Every page and API call follows from it. The app
 * opens in PAMB (D-079), and so do links from before the split, such as /contests/<id>.
 */
const { pathname, search, hash } = window.location;
let current = businessBySchema(pathname.split('/')[1] || '');
if (!current) {
  current = BUSINESSES[0];
  window.history.replaceState(null, '', `/${current.schema}${pathname}${search}${hash}`);
}
export const business: BusinessInfo = current;

/** The API address for the current business, e.g. /api/pamb/contests */
export const apiUrl = (path: string) => `/api/${business.schema}${path}`;

/*
 * What the Contest Setup list can show (D-082). Contests for both businesses are kept with PAMB's,
 * so Both is PAMB's list with only those contests, and PAMB leaves them out.
 */
interface View { label: string; business: BusinessInfo; both: boolean; about: string }
const VIEWS: View[] = [
  ...BUSINESSES.map(b => ({ label: b.code, business: b, both: false, about: `Contests for ${b.code} agents only.` })),
  ...BUSINESSES.filter(b => b.scopes.includes('COMMON')).map(b => ({ label: 'Both', business: b, both: true, about: 'Contests for PAMB and PBTB agents.' })),
];
export const viewFor = (both: boolean): View =>
  VIEWS.find(v => v.business === business && v.both === both) ?? VIEWS.find(v => v.business === business)!;
export const viewOf = (scope: ContestScope | null): View => viewFor(scope === 'COMMON');

/** The list a contest is in, so leaving a contest goes back to where it can be seen */
export function listUrl(view: View, tab?: string) {
  const p = new URLSearchParams({ ...(view.both && { for: 'both' }), ...(tab && { tab }) }).toString();
  return `/contests${p && `?${p}`}`;
}

/** Sits by the Contest Setup heading. Switching loads the page from the start, so nothing from one business stays on screen in the other. */
export function BusinessSwitch({ view }: { view: View }) {
  return (
    <nav className="biz-switch" aria-label="Show contests for">
      {VIEWS.map(v => v === view
        ? <span key={v.label} className="on" aria-current="true" title={v.about}>{v.label}</span>
        : <a key={v.label} href={`/${v.business.schema}${listUrl(v)}`} title={v.about}>{v.label}</a>)}
    </nav>
  );
}

/** Says whose library, catalogue or lists these are, on pages without the switch */
export const BusinessTag = () => <span className="biz-tag" title={business.name}>{business.code}</span>;
