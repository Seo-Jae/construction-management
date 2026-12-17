import {withCellFormulas} from './laborWorkbookCells.js';
import {workbookLayout,worksheetExtraGeometry} from './laborWorkbookLayout.js';
import {formatCell} from './laborSheetFormatting.js';
import {extraCellReader,worksheetExtraEntries} from './workbookExtras.js';
import {matchesWorksheetSearchCell,worksheetSearchMatcher} from './workbookSearch.js';

// Inactive sheets use the same worksheet projection as the editor.
export function findLaborWorkbookSheet(state,sheet,view,options,references){
  const matcher=worksheetSearchMatcher(options);
  const rows=withCellFormulas(state,sheet,view.rows);
  const layout=workbookLayout(sheet,view.columns,state.month),lines=layout.pair?2:1;
  const geometry=worksheetExtraGeometry(layout,rows);
  const extras=state.extraCells?.[sheet]??{};
  const hidden=state.sheetSettings?.[sheet]?.hidden;
  const hiddenRows=new Set(hidden?.rows??[]),hiddenColumns=new Set(hidden?.columns??[]);
  const visible=layout.physicalColumns.filter(group=>!group.columns[0].hiddenCostMonth&&!hiddenColumns.has(group.keys[0]));
  const matches=[];

  for(const [index,row] of rows.entries()){
    if(row._placeholder||row._heading||hiddenRows.has(row.id))continue;
    for(const group of visible)for(const [line,column] of group.columns.entries()){
      const value=row[column.key];
      const raw=row._formulas?.[column.key]??row._inputs?.[column.key]??value;
      const format={...column.defaultFormat,...state.formats?.[sheet+':'+row.id+':'+column.key]};
      const label=column.options?.find(option=>String(option.value)===String(value))?.label;
      const rendered=label??formatCell(value,{...(column.percent?{numberFormat:'percent'}:{}),...format},column.numeric);
      if(matchesWorksheetSearchCell(matcher,options.source,rendered,raw,format.note)){
        matches.push({row:layout.firstRow+index*lines+line,column:group.index,
          text:String(options.source==='notes'?format.note:rendered??raw??''),raw});
      }
    }
  }
  const read=extraCellReader(extras,geometry,(row,column)=>{
    const offset=row-layout.firstRow;
    return rows[Math.floor(offset/lines)]?.[layout.allPhysicalColumns[column]?.keys[offset%lines]];
  },references);
  for(const {row,column,entry} of worksheetExtraEntries(extras,geometry)){
    const value=formatCell(read(row,column),entry.format,false);
    if(matchesWorksheetSearchCell(matcher,options.source,value,entry.value,entry.format?.note)){
      matches.push({row,column,text:String(options.source==='notes'?entry.format.note:value??entry.value??''),raw:entry.value});
    }
  }
  return matches;
}
