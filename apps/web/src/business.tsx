import { COMMON, businessFor, homeBusiness, scopeText as textFor, type BusinessInfo, type ContestScope, type Market } from '@cc/contest';

/*
 * The market's businesses come from the API when the app loads (D-085), so the same build works in
 * every market. Nothing else can be shown without them, so this waits while the API is starting.
 */
async function loadMarket(tries = 15): Promise<Market> {
  const res = await fetch('/api/market').catch(() => null);
  if (res?.ok) return res.json();
  if (tries <= 1 || (res && res.status < 500)) throw new Error('The market settings could not be loaded');
  await new Promise(done => setTimeout(done, 1000));
  return loadMarket(tries - 1);
}
export const market = await loadMarket();
/** With one business there's nothing to choose or tell apart, so the app doesn't mention it */
export const severalBusinesses = market.businesses.length > 1;

/*
 * Which business the user is working in (D-076). Every address says it, /contests?business=pbtb,
 * so links and two open tabs work (D-086). An address without one, or with one this market doesn't
 * have, goes to the home page in the market's home business.
 */
const address = new URLSearchParams(window.location.search).getAll('business');
const named = businessFor(market, address.length === 1 ? address[0] : null);
export const business: BusinessInfo = named ?? homeBusiness(market);

/** Adds the business to an address. Pages get it from links.tsx and API calls from apiUrl, so nothing else needs to. */
export function withBusiness(url: string, b: BusinessInfo = business) {
  const [path, query] = url.split('?');
  const params = new URLSearchParams({ business: b.code.toLowerCase() });
  new URLSearchParams(query).forEach((v, k) => { if (k !== 'business') params.set(k, v); });
  return `${path}?${params}`;
}
/** The API address for the current business, e.g. /api/contests?business=pamb */
export const apiUrl = (path: string) => withBusiness(`/api${path}`);

if (!named) window.history.replaceState(null, '', withBusiness('/contests'));
export const scopeText = (scope: ContestScope) => textFor(market, scope);

/*
 * What the Contest Setup list can show (D-082). Contests for every business are kept with the home
 * business's, so Both is its list with only those contests, and its own option leaves them out.
 */
interface View { label: string; business: BusinessInfo; both: boolean; about: string }
const VIEWS: View[] = [
  ...market.businesses.map(b => ({ label: b.code, business: b, both: false, about: severalBusinesses ? `Contests for ${b.code} agents only.` : '' })),
  ...market.businesses.filter(b => b.scopes.includes(COMMON)).map(b => ({
    label: market.businesses.length > 2 ? 'All' : 'Both', business: b, both: true, about: `Contests for ${scopeText(COMMON).label} agents.`,
  })),
];
export const viewFor = (both: boolean): View =>
  VIEWS.find(v => v.business === business && v.both === both) ?? VIEWS.find(v => v.business === business)!;
export const viewOf = (scope: ContestScope | null): View => viewFor(scope === COMMON);
/** "Contest Setup", with the list or business it's for when there's more than one */
export const setupLabel = (view?: View) => `Contest Setup${severalBusinesses ? ` (${view?.label ?? business.code})` : ''}`;

/** The list a contest is in, so leaving a contest goes back to where it can be seen */
export function listUrl(view: View, tab?: string) {
  const p = new URLSearchParams({ ...(view.both && { for: 'both' }), ...(tab && { tab }) }).toString();
  return `/contests${p && `?${p}`}`;
}

/** Sits by the Contest Setup heading. Switching loads the page from the start, so nothing from one business stays on screen in the other. */
export function BusinessSwitch({ view }: { view: View }) {
  if (VIEWS.length < 2) return null;
  return (
    <nav className="biz-switch" aria-label="Show contests for">
      {VIEWS.map(v => v === view
        ? <span key={v.label} className="on" aria-current="true" title={v.about}>{v.label}</span>
        : <a key={v.label} href={withBusiness(listUrl(v), v.business)} title={v.about}>{v.label}</a>)}
    </nav>
  );
}

/** Says whose library, catalogue or lists these are, on pages without the switch */
export const BusinessTag = () => (severalBusinesses ? <span className="biz-tag" title={business.name}>{business.code}</span> : null);
