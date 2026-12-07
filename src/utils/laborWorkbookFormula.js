import { evaluateSheet } from './laborSheetFormula.js';

// Reuse the bounded formula parser; never execute user input as JavaScript.
const cache=new Map();
export function evaluateNumericExpression(source) {
  if(cache.has(source))return cache.get(source);
  if(/\$|[A-Z]\d/i.test(source))throw Error('이 입력칸은 숫자 계산식을 지원합니다. 셀 주소 대신 숫자를 입력하세요.');
  const result=evaluateSheet([{contract_quantity:source}]);
  if(result.errors.length)throw Error('계산식을 확인해 주세요: '+result.errors[0]);
  const value=result.rows[0].contract_quantity;
  if(typeof value!=='number'||!Number.isFinite(value))throw Error('계산 결과가 유효한 숫자가 아닙니다.');
  if(cache.size>=500)cache.clear();
  cache.set(source,value);
  return value;
}
