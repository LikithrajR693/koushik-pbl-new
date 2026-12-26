import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lookup, parseReport} from '../backend/market.ts';

const row = (group, label, amount) =>
  `<span id="GridView${group}GroupC_ctl04_lblCommName">${label}</span><span id="GridView${group}GroupC_ctl04_lblPrices">${amount}</span>`;
const sample = '<span id="lblDate1">15/08/2026</span><span id="lblDate2">15/08/2026</span>'
  + row('Retail','Tomato',30) + row('Wholesale','Tomato','2,150');
test('keeps report date, region and units even for a city query', () => {
  const result = lookup(parseReport(sample), ['Tomato wholesale Bengaluru']);
  assert.equal(result.locationLabel, 'All India');
  assert.match(result.reportText, /2026-08-15/);
  assert.match(result.reportText, /30.00\/kg/);
  assert.match(result.reportText, /2150.00\/quintal/);
});
test('no made-up prices for missing, ambiguous or differently dated entries', () => {
  assert.throws(() => parseReport('no data'));
  const report = parseReport(sample.replace('lblDate2">15','lblDate2">14'));
  assert.equal(lookup(report,['salt']), null);
  assert.doesNotMatch(lookup(report,['tomatoes']).reportText, /2150/);
  assert.match(lookup(report,['Tomato','soap']).reportText, /No matching national quote for soap/);
});
