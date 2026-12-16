import { BUSINESSES, businessBySchema, type BusinessInfo } from '@cc/contest';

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

/** Sits by the Contest Setup heading. Switching loads the other business from the start, so nothing from the first stays on screen. */
export function BusinessSwitch() {
  return (
    <nav className="biz-switch" aria-label="Business">
      {BUSINESSES.map(b => b === business
        ? <span key={b.code} className="on" aria-current="true" title={b.name}>{b.code}</span>
        : <a key={b.code} href={`/${b.schema}/contests`} title={`Switch to ${b.name}`}>{b.code}</a>)}
    </nav>
  );
}

/** Says whose library, catalogue or lists these are, on pages without the switch */
export const BusinessTag = () => <span className="biz-tag" title={business.name}>{business.code}</span>;
