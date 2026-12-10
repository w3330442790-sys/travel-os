export const kinds = ['trip', 'day', 'route', 'hotel', 'spot', 'food', 'expense'] as const;
export type Kind = typeof kinds[number];
export type Field = {
  key: string;
  label: string;
  type?: 'date' | 'time' | 'text' | 'number' | 'memo' | 'select' | 'image' | 'check' | 'relation' | 'relations';
  options?: readonly string[];
  kind?: Kind;
  required?: boolean;
};
const text = (key: string, label: string): Field => ({ key, label });
const field = (key: string, label: string, type: Field['type'], required = false): Field =>
  ({ key, label, type, required });
const select = (key: string, label: string, ...options: string[]): Field => ({ key, label, type: 'select', options });
const relation = (key: string, label: string, kind: Kind, many = false): Field =>
  ({ key, label, kind, type: many ? 'relations' : 'relation' });
const city = text('city', '城市');
const notes = field('notes', '个人备注', 'memo');
const source = text('source', '信息来源');

export const categories = ['交通', '住宿', '餐饮', '门票', '租车', '油费', '过路费', '油费及过路费', '购物', '其他消费'] as const;
export const availability = ['待核实', '已确认开放', '暂停开放', '季节性开放'] as const;
export const labels: Record<Kind, string> = {
  trip: '旅行', day: '每日行程', route: '自驾路线', hotel: '住宿', spot: '景点', food: '美食', expense: '预算'
};
export const fields: Record<Kind, Field[]> = {
  trip: [
    text('destination', '目的地'), field('start', '开始日期', 'date', true), field('end', '结束日期', 'date', true),
    text('guide', '详细攻略路径（相对旅行目录）'),
    text('style', '旅行类型'), select('state', '状态', '规划中', '进行中', '已归档'),
    text('currency', '货币代码'), field('total', '总预算上限', 'number'), field('totalMin', '总预算下限', 'number'),
    field('image', '目的地照片', 'image'), field('gallery', '相册（每行 Vault 路径|说明）', 'memo'), field('routeSummary', '全程路线', 'memo'),
    field('preparation', '出发前准备与待确认', 'memo'), field('safety', '安全与应急', 'memo'), source, notes
  ],
  day: [
    field('date', '日期', 'date', true), text('destination', '当日目的地'), text('origin', '出发地'),
    text('transport', '交通方式'), field('plan', '主要安排', 'memo'), field('alternative', '备选方案与触发条件', 'memo'),
    field('meals', '用餐计划', 'memo'), field('checks', '待核查事项', 'memo'), field('departure', '建议出发时间', 'time'),
    relation('route', '驾驶路线', 'route'), relation('hotel', '酒店', 'hotel'),
    relation('spots', '景点与游览顺序', 'spot', true), relation('foods', '当地美食', 'food', true),
    text('weather', '天气（手动记录）'), text('road', '道路情况（手动记录）'), source, field('checked', '天气核查日期', 'date'),
    field('planned', '当日预算', 'number'), text('currency', '货币代码'),
    field('warning', '特别提醒', 'memo'), notes
  ],
  route: [
    text('origin', '起点'), text('destination', '终点'),
    field('stops', '导航停靠点（按顺序，每行一处）', 'memo'),
    text('originRegion', '起点城市（百度，可选）'), text('destinationRegion', '终点城市（百度，可选）'),
    text('fromCoord', '高德起点坐标（经度,纬度）'), text('toCoord', '高德终点坐标（经度,纬度）'),
    text('distance', '路线距离（公里）'), text('duration', '预计驾驶时间'), text('scope', '适用范围'),
    select('estimate', '里程与用时状态', '规划估算', '已手动复核'), field('distanceMin', '最短里程（公里）', 'number'),
    field('distanceMax', '最长里程（公里）', 'number'), field('minutesMin', '最短驾驶时间（分钟）', 'number'),
    field('minutesMax', '最长驾驶时间（分钟）', 'number'),
    text('highway', '高速'), text('toll', '收费信息'), text('via', '途经地点'), text('rest', '服务区'),
    text('fuel', '加油站备注'), field('risk', '山路与危险路段', 'memo'),
    select('difficulty', '驾驶难度', '待评估', '低', '中', '高'), source, notes
  ],
  hotel: [
    city, text('area', '住宿区域'), text('address', '地址'), text('phone', '酒店电话'), field('price', '价格', 'number'),
    field('priceMin', '参考价格下限', 'number'), field('priceMax', '参考价格上限', 'number'), text('currency', '货币代码'),
    field('checkin', '入住日期', 'date'), field('checkout', '退房日期', 'date'), text('parking', '停车情况'),
    text('breakfast', '早餐'), field('cancellation', '取消政策', 'memo'), field('image', '酒店照片', 'image'),
    field('review', '个人评价', 'memo'), field('favorite', '收藏', 'check'), source, notes
  ],
  spot: [
    city, text('location', '地理位置'), field('image', '景点图片', 'image'), text('hours', '开放时间'),
    text('ticket', '门票'), text('duration', '预计游览时长'), text('distance', '交通距离'),
    text('season', '适合季节'), field('features', '景点特色', 'memo'), text('parking', '停车情况'),
    text('official', '官网或联系方式'), select('status', '开放状态', ...availability), source,
    field('checked', '最近核查日期', 'date'), notes
  ],
  food: [
    city, field('features', '当地特色', 'memo'), text('restaurant', '推荐餐厅'), text('address', '餐厅地址'),
    field('price', '人均价格', 'number'), text('currency', '货币代码'), text('hours', '营业时间'),
    text('signature', '招牌菜'), select('solo', '独自用餐', '待核实', '适合', '视情况', '不适合'),
    text('rating', '个人评分'), field('favorite', '收藏', 'check'), source, field('checked', '来源核查日期', 'date'), notes
  ],
  expense: [
    field('date', '日期', 'date'), select('category', '分类', ...categories), text('currency', '货币代码'),
    field('planned', '分类预算上限', 'number'), field('plannedMin', '分类预算下限', 'number'),
    field('actual', '实际支出', 'number'), notes
  ]
};
