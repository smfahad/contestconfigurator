import { businessFor, homeBusiness, type BusinessInfo, type Market } from '@cc/contest';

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
 * Which business the user is working in (D-076). Every address has it after the page's name,
 * /contests/:business/:id, so links and two open tabs work (D-088). An address without one, or with
 * one this market doesn't have, goes to the home page in the market's home business.
 */
const named = businessFor(market, window.location.pathname.split('/')[2]);
export const business: BusinessInfo = named ?? homeBusiness(market);

/**
 * Puts the business in an address, after the first part: /contests/123 becomes /contests/pamb/123.
 * Pages get it from links.tsx and API calls from apiUrl, so nothing else needs to.
 */
export const withBusiness = (path: string, b: BusinessInfo = business) =>
  path.replace(/^\/[^/?]+/, first => `${first}/${b.code.toLowerCase()}`);
/** The API address for the current business, e.g. /api/contests/pamb */
export const apiUrl = (path: string) => `/api${withBusiness(path)}`;

if (!named) window.history.replaceState(null, '', withBusiness('/contests'));

/** "Contest Setup", with the business when there's more than one */
export const setupLabel = () => `Contest Setup${severalBusinesses ? ` (${business.label})` : ''}`;
/** One line on whose agents a business's contests are for, shown under the switch */
export const aboutBusiness = (b: BusinessInfo = business) => !severalBusinesses ? ''
  : b.agents ? `Contests for ${b.label} agents only.`
  : `Contests for agents of every business: ${market.businesses.filter(x => x.agents).map(x => x.label).join(' and ')}.`;

/** Sits by the Contest Setup heading, one option per business (D-089). Switching loads the page from the start, so nothing from one business stays on screen in the other. */
export function BusinessSwitch() {
  if (!severalBusinesses) return null;
  return (
    <nav className="biz-switch" aria-label="Show contests for">
      {market.businesses.map(b => b === business
        ? <span key={b.code} className="on" aria-current="true" title={b.name}>{b.label}</span>
        : <a key={b.code} href={withBusiness('/contests', b)} title={b.name}>{b.label}</a>)}
    </nav>
  );
}

/** Says whose contest, library, catalogue or lists these are, on pages without the switch */
export const BusinessTag = () => (severalBusinesses ? <span className="biz-tag" title={business.name}>{business.label}</span> : null);
