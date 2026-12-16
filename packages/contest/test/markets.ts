import { readFileSync } from 'node:fs';
import { readMarket } from '../src/index.ts';

export const rawMarket = (id: string) => JSON.parse(readFileSync(new URL(`../../../markets/${id}.json`, import.meta.url), 'utf8'));
export const MALAYSIA = readMarket(rawMarket('malaysia'));
export const ONE = readMarket(rawMarket('examples/one-business'));
export const TWO = readMarket(rawMarket('examples/two-businesses'));
