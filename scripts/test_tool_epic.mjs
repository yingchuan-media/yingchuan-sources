import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {build} from './discovery/build.mjs';

const name = 'tool-epic.ycplugin';
const bytes = readFileSync(new URL('../extensions/' + name, import.meta.url), 'utf8');
const {manifest, files} = JSON.parse(bytes);
const script = files[manifest.entry];
const plugin = (await import('data:text/javascript;base64,' + Buffer.from(script).toString('base64'))).default;
const tool = plugin.catalog().tools.find(t => t.id === 'schedule');
const schedule = tool.recipe;
const game = schedule.output.components.find(c => c.path === '$.data.Catalog.searchStore.elements');

test('Epic package matches the template and entry digest', () => {
  assert.equal(bytes, build().find(([file]) => file === name)[1]);
  assert.equal(manifest.integrity.files[manifest.entry],
    'sha256-' + createHash('sha256').update(script).digest('base64'));
});

// Exercise the packaged schedule with only the selectors used by its date cards.
const read = (row, path) => path.slice(2).replaceAll('[0]', '.0').split('.').reduce((v, k) => v?.[k], row);
const matches = (row, rule) => Object.entries(rule.where ?? {}).every(([path, v]) => read(row, path) === v);
const offer = (n, id, type = 'PERCENTAGE') => ({
  startDate: id + '-start', endDate: id + '-end',
  discountSetting: {discountType: type, discountPercentage: n}
});
function dates(now, next = []) {
  const groups = rows => rows.map(promotionalOffers => ({promotionalOffers}));
  const item = {promotions:{promotionalOffers:groups(now), upcomingPromotionalOffers:groups(next)}};
  const result = [];
  for (const rule of game.components) {
    if (!matches(item, rule)) continue;
    if (rule.bind?.text?.path) result.push(read(item, rule.bind.text.path));
    if (!rule.path?.startsWith('$.promotions.')) continue;
    const period = rule.components[0];
    for (const group of read(item, rule.path)) {
      for (const row of read(group, period.path)) {
        if (!matches(row, period)) continue;
        for (const field of period.components.filter(c => c.data)) result.push(read(row, field.path));
      }
    }
  }
  return result;
}

test('Epic only attaches a deadline to a qualifying current offer', () => {
  assert.deepEqual(dates([[offer(0, 'now')]]), ['now-start', 'now-end', 'now-end']);
  assert.deepEqual(dates([[offer(50, 'half')]]), []);
  assert.deepEqual(dates([]), []);
  assert.deepEqual(dates([[offer(0, 'amount', 'AMOUNT'), offer('0', 'string'), offer(false, 'bool'),
    {discountSetting:{discountPercentage:0}, endDate:'untyped'}, {endDate:'missing'}]]), []);
});

test('Epic checks every offer and separates current and upcoming dates', () => {
  const mixed = dates([[offer(50, 'half'), offer(0, 'a')], [offer(0, 'b')]],
    [[offer(50, 'other'), offer(0, 'next')]]);
  assert.deepEqual(mixed, ['a-start', 'a-end', 'b-start', 'b-end', 'next-start', 'next-end']);
});

test('legacy clients ignoring where see a neutral offer deadline, never a free claim', () => {
  const row = {promotions:{promotionalOffers:[{promotionalOffers:[offer(50, 'paid')]}]}};
  const deadline = game.components.find(rule => rule.bind?.text?.path);
  assert.equal(read(row, deadline.bind.text.path), 'paid-end');
  assert.equal(deadline.title, '首条优惠截止（UTC）');
  assert.doesNotMatch(tool.name + JSON.stringify(game), /本期截止|限免|免费/);
  assert.match(schedule.output.components[0].text, /普通折扣，不代表免费/);
});
