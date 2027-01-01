// The real Windows shell, a separate Chromium profile and an offline Supabase fixture.
import {build,preview} from 'vite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const outDir=mkdtempSync(join(tmpdir(),'wl-safety-'));
let server;
const options={root:resolve('tests/safety'),publicDir:resolve('public'),configFile:resolve('vite.config.js'),logLevel:'error',
  resolve:{alias:[{find:/^(\.\.?\/)+supabaseClient(\.js)?$/,replacement:resolve('tests/safety/mock.js')}]},
  build:{outDir,emptyOutDir:false},preview:{host:'127.0.0.1',port:48176,strictPort:true}};
try{
  await build(options);
  server=await preview(options);
  const child=spawn(process.execPath,['desktop/scripts/run.mjs','--desktop-smoke-test','--safety-layout',
    '--disable-backgrounding-occluded-windows','--disable-features=CalculateNativeWinOcclusion'],
    {stdio:'inherit',windowsHide:true,env:{...process.env,WOOKLIM_DESKTOP_DEV_URL:'http://127.0.0.1:48176'}});
  const [code]=await once(child,'exit');process.exitCode=code??1;
}finally{
  server?.httpServer.close();
  rmSync(outDir,{recursive:true,force:true,maxRetries:3});
}
