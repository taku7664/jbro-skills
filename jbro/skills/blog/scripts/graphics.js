'use strict';

const {list, string, html, fill, requireThat} = require('./common');

function table(block, parts) {
  const columns = list(block.columns,'열 제목');
  const row = (items, header) => {
    requireThat(list(items,'행').length === columns.length,'표 열 개수 불일치');
    const tag = header ? 'th' : 'td';
    return '<tr>' + items.map(item => {
      const text = Number.isFinite(item) ? item : string(item,'셀');
      const wrap = String(text).length <= 12 ? 'white-space:nowrap' : 'min-width:9em;overflow-wrap:anywhere';
      return `<${tag}${header ? ' scope="col"' : ''} style="padding:.55em;border-bottom:1px solid #899a9b70;${wrap}">${html(text)}</${tag}>`;
    }).join('') + '</tr>';
  };
  return fill(parts.table, {caption:html(string(block.caption,'표 설명')),
    head:row(columns,true),rows:list(block.rows,'표').map(items=>row(items,false)).join('')});
}

function chart(block, parts, number) {
  const rows = list(block.rows,'그래프');
  for (const pair of rows) {
    requireThat(Array.isArray(pair) && pair.length === 2 && Number.isFinite(pair[1]) && pair[1] >= 0,
      '막대는 이름과 0 이상 유한 수 필요');
    string(pair[0],'데이터 이름');
  }
  const max = Math.max(...rows.map(pair=>pair[1])) || 1;
  const unit = html(string(block.unit,'단위'));
  const body = rows.map(([label,n]) => fill(parts.bar, {
    label:html(label),value:html(n)+' '+unit,width:(n/max*100).toFixed(3)
  })).join('');
  return fill(parts.figure,{body,label:'차트 '+String(number).padStart(2,'0'),caption:html(string(block.caption,'그래프 해석'))});
}
module.exports = {table,chart};
