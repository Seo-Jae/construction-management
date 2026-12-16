const formulaMessages={
  '#DIV/0!':'수식에서 나누는 값이 0이거나 비어 있습니다. 참조한 값을 확인해 주세요.',
  '#REF!':'수식이 참조하는 셀이나 시트를 찾을 수 없습니다.',
  '#CYCLE!':'수식이 자기 자신이나 서로의 결과를 참조하고 있습니다.',
  '#VALUE!':'수식에 사용한 값의 형식이 맞지 않습니다.',
  '#NUM!':'수식 결과가 계산할 수 있는 숫자 범위를 벗어났습니다.',
  '#FORMULA!':'수식의 괄호나 연산자 등 입력 형식을 확인해 주세요.',
  '#NAME?':'수식에서 지원하는 함수 이름이나 셀 주소를 확인해 주세요.',
  '#ARGS!':'함수에 입력한 값의 개수와 순서를 확인해 주세요.',
  '#N/A':'수식에서 찾는 값이 참조한 범위에 없습니다.',
  '#LIMIT!':'수식이 참조하는 범위나 계산 단계가 너무 많습니다.',
  '#NULL!':'수식에서 참조하는 두 범위가 겹치지 않습니다.',
  '#SPILL!':'수식 결과를 표시할 셀에 다른 값이 있습니다.',
  '#CALC!':'수식의 조건이나 참조 범위를 확인해 주세요.',
};
const formulaCode=/#(?:DIV\/0!|REF!|CYCLE!|VALUE!|NUM!|FORMULA!|NAME\?|ARGS!|N\/A\b|LIMIT!|NULL!|SPILL!|CALC!)/u;

export function isWorkbookFormulaError(value){
  return typeof value==='string'&&Object.hasOwn(formulaMessages,value);
}

export function workbookFormulaErrorCode(error){
  return formulaCode.exec(String(error?.message??error??''))?.[0];
}

export function workbookWarningText(error){
  return String(error??'').split('\n').map(line=>{
    const match=formulaCode.exec(line);
    if(!match)return line;
    const address=line.slice(0,match.index).trim().replace(/:\s*$/u,'');
    const detail=line.slice(match.index+match[0].length).trim();
    return [address,detail&&!formulaCode.test(detail)?detail:formulaMessages[match[0]]].filter(Boolean).join(' · ');
  }).join('\n');
}
