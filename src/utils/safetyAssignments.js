// Do not trust any data from the socket. Only the permission-checked RPC
// supplies site names, workers and findings. Never reuse a closing channel.
let disconnected=Promise.resolve();
export function watchSafetyAssignments(client,userId,refresh,clock=window) {
  let disposed=false;
  let channel;
  let timer;
  let fallback;
  const invalidate=()=>{
    if(disposed || timer!=null)return;
    timer=clock.setTimeout(()=>{
      timer=null;
      if(!disposed)refresh();
    },30);
  };
  function offline(){
    if(!disposed && fallback==null)fallback=clock.setInterval(invalidate,10000);
  }
  function status(value){
    if(disposed)return;
    if(value==='SUBSCRIBED'){
      clock.clearInterval(fallback);
      fallback=null;
      invalidate(); // cover a commit during initial subscription or reconnect
    }else offline();
  }
  offline();
  clock.addEventListener('online',invalidate);
  disconnected.then(async()=>{
    if(disposed)return;
    await client.realtime.setAuth();
    if(disposed)return;
    channel=client.channel('safety-assignments:'+userId,{config:{private:true}});
    channel.on('broadcast',{event:'refresh'},invalidate).subscribe(status);
  }).catch(offline);
  return ()=>{
    disposed=true;
    clock.removeEventListener('online',invalidate);
    clock.clearTimeout(timer);
    clock.clearInterval(fallback);
    if(channel)disconnected=Promise.resolve(client.removeChannel(channel)).catch(()=>{});
  };
}
