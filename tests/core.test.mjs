import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecord, renderNote, readNote, replaceNote, summarizeBudget, dateOffset, navigationLinks } from '../src/model.ts';

test('notes round trip safely with code fences, YAML characters and private keys', () => {
  const data = createRecord('hotel', 'hotel-1', 'trip-1', {
    name: '湖边: # 二号店', notes: '第一行\n```\n第二行', orderNumber: 'private'
  });
  const text = renderNote(data);
  assert.doesNotMatch(text, /private/);
  assert.deepEqual(readNote(text).record, data);
});

test('updates keep user content outside the managed region and reject stale edits', () => {
  const data = createRecord('day', 'day-01', 'trip-1', { name: '周五', date: '2032-06-15' });
  const text = renderNote(data) + '\n附录\n';
  const baseline = readNote(text).managed;
  const updated = { ...data, fields: { ...data.fields, name: '大理' } };
  assert.match(replaceNote(text, baseline, updated), /附录\s*$/);
  assert.throws(() => replaceNote(renderNote(updated), baseline, data), /已变化/);
});

test('budget keeps currencies distinct and sums decimal currency in minor units', () => {
  const items = [
    { category: '住宿', currency: 'CNY', planned: '200', actual: '100.10' },
    { category: '住宿', currency: 'CNY', planned: '', actual: '0.20' },
    { category: '交通', currency: 'JPY', planned: '1000', actual: '900' }
  ];
  const totals = summarizeBudget(items);
  assert.equal(totals.CNY.actual, 100.3);
  assert.equal(totals.CNY.categories['住宿'].planned, 200);
  assert.equal(totals.JPY.actual, 900);
  assert.equal(summarizeBudget([{ currency: 'KWD', category: '交通', actual: '0.001' }]).KWD.actual, 0.001);
});

test('navigation requires two places and encodes user labels', () => {
  assert.deepEqual(navigationLinks('', '大理', true), []);
  const links = navigationLinks('A&B', '大理', true);
  assert.equal(new URL(links[0].url).searchParams.get('keyword'), '大理');
  assert.equal(new URL(links.find(item => item.url.startsWith('https://api.map.baidu.com')).url).searchParams.get('origin'), 'A&B');
  const crossCity = navigationLinks('甲地', '乙地', false, '', '', false, '甲城', '乙城')[1];
  assert.equal(new URL(crossCity.url).searchParams.get('destination_region'), '乙城');
  assert.equal(new URL(links.find(item => item.url.startsWith('https://api.map.baidu.com')).url).searchParams.get('origin_region'), '全国');
  assert.ok(links.some(item => item.url.startsWith('baidumap:')));
  assert.ok(navigationLinks('甲地', '乙地', true, '116.1,39.9', '116.2,39.8')
    .some(item => item.url.startsWith('iosamap://navi?')));
  assert.ok(navigationLinks('甲地', '乙地', true, '', '', true)
    .some(item => item.url.startsWith('androidamap://keywordNavi?')));
});

test('date arithmetic handles leap days and month boundaries', () => {
  assert.equal(dateOffset('2028-02-28', 1), '2028-02-29');
  assert.equal(dateOffset('2032-01-01', -1), '2031-12-31');
});
