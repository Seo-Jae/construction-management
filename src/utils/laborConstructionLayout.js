import {buildFloorVisualCells} from './buildingUnits.js';

// Preserve the system floor/line geometry, including non-residential piloti cells.
export function constructionGroups(rows, configs={}) {
  const names=[...new Set(rows.map(r=>r.building))].sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
  return names.map(name=>{
    const units=rows.filter(r=>r.building===name),byUnit=new Map(units.map(r=>[String(r.unit),r]));
    const config=configs[name]||Object.entries(configs).find(([key])=>key.replace(/동$/,'')===name.replace(/동$/,''))?.[1];
    const maxFloor=Math.max(Number(config?.floors)||0,...units.map(r=>Number(r.floor)));
    const max=Number(config?.unitsPerFloor)||Math.max(...units.map(r=>Number(r.unit)%100));
    const floors=Array.from({length:maxFloor},(_,i)=>{
      const floor=maxFloor-i;
      const cells=buildFloorVisualCells(config||{unitsPerFloor:max},floor).map(cell=>({...cell,record:byUnit.get(cell.unitCode)}));
      return [floor,cells];
    });
    return {name,max,floors};
  });
}
