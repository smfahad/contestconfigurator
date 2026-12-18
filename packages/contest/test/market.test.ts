import { test } from 'node:test';
import assert from 'node:assert/strict';
import { businessFor, homeBusiness, publicMarket, readMarket } from '../src/index.ts';
import { MALAYSIA, ONE, TWO, rawMarket } from './markets.ts';

test("Malaysia has one schema per business, and a business of its own for contests that cover both (D-089)", () => {
  assert.deepEqual(MALAYSIA.businesses.map(b => [b.code, b.label, b.schema, b.agents?.value ?? null]),
    [['PAMB', 'PAMB', 'pamb', 'PAMB'], ['PBTB', 'PBTB', 'pbtb', 'PBTB'], ['PAMB_PBTB', 'Both', 'pamb_pbtb', null]]);
  assert.equal(homeBusiness(MALAYSIA).code, 'PAMB');
});

test('a market lists only the businesses it has: one, two, or two and a combined one', () => {
  assert.deepEqual(ONE.businesses.map(b => [b.code, b.agents]), [['SOLO', null]]);
  assert.deepEqual(TWO.businesses.map(b => b.code), ['NORTH', 'SOUTH']);
  assert.equal(homeBusiness(TWO).code, 'NORTH');
});

test("the browser never gets a schema, and an address names a business by its code, not its schema", () => {
  assert.doesNotMatch(JSON.stringify(publicMarket(TWO)), /schema|_contests|time_zone/);
  for (const v of ['south', 'SOUTH']) assert.equal(businessFor(TWO, v)!.code, 'SOUTH');
  for (const v of ['south_contests', 'COMMON', 'both', '', undefined, ['north', 'south']]) assert.equal(businessFor(TWO, v), null);
  assert.equal(businessFor(MALAYSIA, 'pamb_pbtb')!.label, 'Both');
});

test('settings that would break an address or a query are refused, with the reason', () => {
  const bad = (change: (m: any) => void, why: RegExp, id = 'examples/two-businesses') => {
    const raw = rawMarket(id);
    change(raw);
    assert.throws(() => readMarket(raw), why);
  };
  bad(m => { m.businesses[0].schema = 'x; DROP SCHEMA y'; }, /NORTH: schema must be/);
  bad(m => { m.businesses[0].schema = 'shared'; }, /NORTH: schema must be/);
  bad(m => { m.businesses[0].code = 'North'; }, /North: code must be/);
  bad(m => { m.businesses[1].schema = m.businesses[0].schema; }, /same schema/);
  bad(m => { m.businesses[0].label = ' '; }, /NORTH: label must be/);
  // One business without agents covers everyone; two would mean a filter was forgotten
  bad(m => { delete m.businesses[0].agents; delete m.businesses[1].agents; }, /only one business can leave out agents/);
  bad(m => { m.time_zone = 'Nowhere'; }, /time_zone/);
  bad(m => { m.businesses = []; }, /at least one business/);
  assert.throws(() => readMarket(null), /name is missing/);
  const ok = rawMarket('examples/two-businesses');
  delete ok.businesses[1].agents;
  assert.equal(readMarket(ok).businesses[1].agents, null);
});
