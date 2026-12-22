import { parseGroupPayload, parseFmtPayload } from '../src/keyboards.js';

const cases = [
  ['grp with week', parseGroupPayload('main:208 ИСП:2026-12-21:2026-12-26')],
  ['grp no week', parseGroupPayload('first:101 МСР-П')],
  ['grp with dash', parseGroupPayload('main:107 СР-К:2026-12-21:2026-12-26')],
  ['fmt image', parseFmtPayload('image:main:208 ИСП:2026-12-21:2026-12-26')],
  ['fmt text no week', parseFmtPayload('text:main:208 ИСП')],
  ['fmt first', parseFmtPayload('text:first:101 МСР-П:2026-09-07:2026-09-12')],
];
for (const [name, v] of cases) console.log(name, '→', JSON.stringify(v));
