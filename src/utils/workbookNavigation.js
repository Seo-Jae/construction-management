export const ARROW_STEPS={
  ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1],
};

export function arrowDestination(start,delta,{step,occupied},jump=false){
  let target=step(start,delta);
  if(!jump)return target;
  const block=occupied(start)&&occupied(target);
  while(block||!occupied(target)){
    const next=step(target,delta);
    if(next.row===target.row&&next.column===target.column||block&&!occupied(next))break;
    target=next;
  }
  return target;
}
