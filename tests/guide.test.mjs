import assert from 'node:assert/strict';
import test from 'node:test';
import { dayGuide, routeStops, placeQuery, guidePath } from '../src/guide.ts';

test('old guide tables supply meal notes and an explicitly conditional alternative', () => {
  const notes = '## 当天怎么走\n\n| 早餐、午餐、晚餐 | 粥\\|饼；午饭自带 |\n\n<!-- travel-os:managed:start -->\n| 早餐、午餐、晚餐 | ignored |';
  const result = dayGuide({ plan: '查开放终点。若关闭，改走古镇；晴天另选公园。', notes: '保留个人备注' }, notes);
  assert.deepEqual(result, { plan: '查开放终点。', alternative: '若关闭，改走古镇；晴天另选公园。',
    meals: '粥|饼；午饭自带', checks: '', notes: '保留个人备注' });
  assert.equal(dayGuide({ plan: '原计划', alternative: '明确的备选', meals: '拉面', warning: '待核查' }, notes).meals, '拉面');
  assert.equal(dayGuide({ plan: '以天气为准。', notes: '私密笔记' }, '').notes, '私密笔记');
});

test('route stops use concrete locations and accept an explicitly ordered round trip', () => {
  assert.deepEqual(routeStops({ destination: '东岸、观景台后返古镇' }), ['东岸', '观景台']);
  assert.deepEqual(routeStops({ destination: '山口→湿地公园→市区' }), ['山口', '湿地公园']);
  assert.deepEqual(routeStops({ destination: '经新桥往返保护区管理站' }), ['新桥', '保护区管理站']);
  assert.deepEqual(routeStops({ destination: '旧值', stops: '港口\n集市\n港口' }), ['港口', '集市', '港口']);
  assert.deepEqual(routeStops({ destination: '以门店订单定位为准' }), []);
});

test('hotel searches keep store names and guide paths stay inside the trip folder', () => {
  assert.equal(placeQuery('hotel', { name: '联发酒店（东站店）', city: '江城', area: '市区', address: '以门店订单定位为准' }), '江城 联发酒店（东站店）');
  assert.equal(placeQuery('hotel', { name: '站附近住宿', city: '江城', area: '站附近' }), '江城 站附近');
  assert.equal(placeQuery('spot', { name: '山口（备选）', city: '江城', location: '待核实' }), '江城 山口');
  assert.equal(guidePath('Travel OS/Trips/test', '攻略/自驾.md'), 'Travel OS/Trips/test/攻略/自驾.md');
  assert.equal(guidePath('Travel OS/Trips/test', '../私人资料.md'), undefined);
});
