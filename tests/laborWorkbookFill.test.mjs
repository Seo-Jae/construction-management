import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eachFillCell,fillArea} from '../src/utils/workbookFill.js';
import {shiftExpression} from '../src/utils/workbookExpression.js';

function result(matrix,source,target,alternate=false,copyOnly){
  const changes=[];
  eachFillCell(source,target,{
    read:(r,c)=>matrix[r][c],
    shift:(value,r,c,row,column)=>typeof value==='string'&&value.startsWith('=')
      ?shiftExpression(value,row-r,column-c):value,
    alternate,copyOnly,visit:(r,c,value)=>changes.push([r,c,value]),
  });
  return changes;
}

test('fill selects one axis and never replaces the source',()=>{
  const source=[2,3,4,5];
  assert.equal(fillArea(source,3,4),null);
  assert.deepEqual(fillArea(source,7,6),[2,7,4,5]);
  assert.deepEqual(fillArea(source,1,0),[2,3,0,5]);
  assert.deepEqual(result([[2],[4]],[0,1,0,0],[0,3,0,0]),[[2,0,6],[3,0,8]]);
});

test('fill repeats or extends a series and can force codes to be copied',()=>{
  assert.deepEqual(result([[8]],[0,0,0,0],[0,1,0,0]),[[1,0,8]]);
  assert.deepEqual(result([[8]],[0,0,0,0],[0,1,0,0],true),[[1,0,9]]);
  assert.deepEqual(result([[2],[4]],[0,1,0,0],[0,3,0,0],true),[[2,0,2],[3,0,4]]);
  assert.deepEqual(result([['동01']],[0,0,0,0],[0,2,0,0]),[[1,0,'동02'],[2,0,'동03']]);
  assert.deepEqual(result([['P01']],[0,0,0,0],[0,1,0,0],false,()=>true),[[1,0,'P01']]);
});

test('fill left and up shifts relative and mixed references',()=>{
  assert.deepEqual(result([[null,null,'=D5+$E5+F$6+$G$7']],[0,0,2,2],[0,0,0,2]),
    [[0,0,'=B5+$E5+D$6+$G$7'],[0,1,'=C5+$E5+E$6+$G$7']]);
  assert.deepEqual(result([[null],[null],['=B7+$C$8']],[2,2,0,0],[0,2,0,0]),
    [[0,0,'=B5+$C$8'],[1,0,'=B6+$C$8']]);
});
