import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homeBusiness, readMarket, type MarketSettings } from '@cc/contest';

try { process.loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url))); } catch { /* no .env: use the environment */ }

/*
 * The market this deployment serves (D-085): MARKET=malaysia reads markets/malaysia.json. There is
 * no default, so a new market can't start up as another one by accident.
 */
export const marketId = process.env.MARKET || '';
function load(): MarketSettings {
  if (!/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(marketId)) throw new Error('Set MARKET to the name of a file in markets/, for example MARKET=malaysia (see markets/README.md)');
  const file = fileURLToPath(new URL(`../../../markets/${marketId}.json`, import.meta.url));
  try { return readMarket(JSON.parse(readFileSync(file, 'utf8'))); } catch (e) { throw new Error(`markets/${marketId}.json: ${(e as Error).message}`); }
}
export const market = load();
export const home = homeBusiness(market);
