'use strict';

// 언어별 읽기가 함께 쓰는 작은 도구.
const path=require('node:path');

const nameOf=file=>path.posix.basename(file).replace(/\.[^.]+$/,'');
const squeeze=text=>text.split(/\s+/).filter(Boolean).join(' ');

// 문자열과 주석처럼 코드가 아닌 구간을 빈칸으로 바꾼다. 줄 수와 자리는 그대로 남는다.
// find(at)는 [끝, 지울지]를 돌려주고, 코드면 null을 돌려준다.
function scan(text,find){
  let out='',from=0,at=0;
  while(at<text.length){
    const found=find(at);
    if(!found){at++;continue;}
    const [end,drop]=found;
    if(drop){out+=text.slice(from,at)+text.slice(at,end).replace(/[^\n]/g,' ');from=end;}
    at=Math.max(end,at+1);
  }
  return out+text.slice(from);
}

// 주석 조각을 글자만 이어 붙인다.
const plain=parts=>parts.map(one=>one.text??one.code??one.param??one.ref).join('');

// 클래스 설명에서 `하지 않는 일:`로 시작하는 문단을 떼어 낸다. 빈 줄이나 다음 XML 표시에서 끝난다.
const AVOIDS=/(^|\n|>)[ \t]*(?:하지 않는 일|Does not):[ \t]*([\s\S]*?)(?=\n[ \t]*\n|<\/?(?:summary|remarks|para|param|typeparam|returns|exception|example)\b|$)/;
function avoidsOf(text){
  const found=text.match(AVOIDS);
  return found?[text.replace(AVOIDS,(all,before)=>before),squeeze(found[2])]:[text,''];
}

// 안쪽 클래스까지 모든 멤버를 자리 이름과 함께 돌려준다.
function* every(members,before=''){
  for(const member of members){
    yield [before+member.name,member];
    yield* every(member.members||[],before+member.name+'.');
  }
}

module.exports={nameOf,squeeze,scan,plain,avoidsOf,every};
