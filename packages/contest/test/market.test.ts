import { test } from 'node:test';
import assert from 'node:assert/strict';
import { businessFor, homeBusiness, publicMarket, readMarket, scopeFor, scopeText } from '../src/index.ts';
import { MALAYSIA, ONE, TWO, rawMarket } from './markets.ts';

test("Malaysia's settings give the businesses, choices and labels it had before they moved out of the code (D-085)", () => {
  assert.deepEqual(MALAYSIA.businesses.map(b => [b.code, b.schema, b.scopes]), [['PAMB', 'pamb', ['COMMON', 'PAMB']], ['PBTB', 'pbtb', ['PBTB']]]);
  assert.deepEqual(scopeText(MALAYSIA, 'COMMON'), { label: 'PAMB and PBTB', help: 'agents of both businesses' });
  assert.deepEqual(scopeText(MALAYSIA, 'PAMB'), { label: 'PAMB only', help: 'PBTB agents are left out' });
});

test('with one business there is nothing to choose, even if it is marked as keeping common contests', () => {
  assert.equal(scopeFor(ONE.businesses[0], null), 'SOLO');
  const raw = rawMarket('examples/one-business');
  raw.businesses[0].keeps_common = true;
  assert.deepEqual(readMarket(raw).businesses[0].scopes, ['SOLO']);
});

test("the browser never gets a schema, and an address names a business by its code, not its schema", () => {
  assert.doesNotMatch(JSON.stringify(publicMarket(TWO)), /schema|_contests|time_zone/);
  for (const v of ['south', 'SOUTH']) assert.equal(businessFor(TWO, v)!.code, 'SOUTH');
  for (const v of ['south_contests', 'COMMON', 'both', '', undefined, ['north', 'south']]) assert.equal(businessFor(TWO, v), null);
});

test('the home business is the one that keeps common contests, or the first', () => {
  const raw = rawMarket('examples/two-businesses');
  raw.businesses.reverse();
  assert.equal(homeBusiness(readMarket(raw)).code, 'NORTH');
  raw.businesses.forEach((b: any) => { delete b.keeps_common; });
  const m = readMarket(raw);
  assert.equal(homeBusiness(m).code, 'SOUTH');
  assert.ok(m.businesses.every(b => b.scopes.length === 1));
});

test('settings that would break an address or a query are refused, with the reason', () => {
  const bad = (change: (m: any) => void, why: RegExp, id = 'examples/two-businesses') => {
    const raw = rawMarket(id);
    change(raw);
    assert.throws(() => readMarket(raw), why);
  };
  bad(m => { m.businesses[0].schema = 'x; DROP SCHEMA y'; }, /NORTH: schema must be/);
  bad(m => { m.businesses[0].schema = 'shared'; }, /NORTH: schema must be/);
  bad(m => { m.businesses[0].code = 'COMMON'; }, /COMMON: code must be/);
  bad(m => { m.businesses[0].code = 'API'; }, /API: code must be/);
  bad(m => { m.businesses[1].schema = m.businesses[0].schema; }, /same schema/);
  bad(m => { m.businesses[1].keeps_common = true; }, /only one business/);
  bad(m => { delete m.businesses[1].agents; }, /SOUTH: agents needs/);
  bad(m => { m.time_zone = 'Nowhere'; }, /time_zone/);
  bad(m => { m.businesses = []; }, /at least one business/);
  assert.throws(() => readMarket(null), /name is missing/);
});
