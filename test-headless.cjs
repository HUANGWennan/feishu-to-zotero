const {spawn}=require('child_process'), fs=require('fs'), net=require('net'), path=require('path');

const os = require('os');
const f = fs.mkdtempSync(path.join(os.tmpdir(),'feishu-import-test-'));
for (const dir of ['profile-e','data','addon']) fs.mkdirSync(path.join(f,dir));
require('child_process').execFileSync('python3',[path.join(__dirname,'test_prepare.py'),path.join(f,'profile-e','batch')]);
fs.copyFileSync(path.join(__dirname,'addon','manifest.json'),path.join(f,'addon','manifest.json'));
fs.writeFileSync(path.join(f,'addon','bootstrap.js'),fs.readFileSync(path.join(__dirname,'addon','bootstrap.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'fixture.js'),'utf8'));
fs.writeFileSync(path.join(f,'profile-e','user.js'),[
 ['extensions.zotero.dataDir',path.join(f,'data')],['extensions.zotero.useDataDir',true],
 ['extensions.zotero.firstRun2',false],['extensions.zotero.httpServer.enabled',false],
 ['devtools.debugger.remote-enabled',true],['devtools.debugger.force-local',true],
 ['devtools.debugger.remote-websocket',false],['devtools.debugger.prompt-connection',false],
 ['extensions.zotero.sync.autoSync',false]
].map(([k,v])=>'user_pref('+JSON.stringify(k)+','+JSON.stringify(v)+');').join('\n'));
console.log(f);
function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
(async()=>{
const port=await new Promise((r,j)=>{const s=net.createServer();s.once('error',j);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>r(p))})});
const log=fs.openSync(path.join(f,'run-e.log'),'w');
const child=spawn('/Applications/Zotero.app/Contents/MacOS/zotero',['-no-remote','-profile',path.join(f,'profile-e'),'-start-debugger-server',String(port)],{env:{...process.env,MOZ_HEADLESS:'1'},stdio:['ignore',log,log]});
let socket;
try {
  for(let i=0;i<350;i++){
    socket=await new Promise(r=>{const c=net.createConnection(port,'127.0.0.1'); c.once('error',()=>r(null)); c.once('connect',()=>r(c));});
    if(socket)break; await sleep(200);
  }
  if(!socket) throw new Error('fixture debugger not available');
  let buf=Buffer.alloc(0);
  const events=[], wait=[];
  const next=()=>events.length?Promise.resolve(events.shift()):new Promise(r=>wait.push(r));
  socket.on('data',chunk=>{buf=Buffer.concat([buf,chunk]);while(true){const i=buf.indexOf(58);if(i<0)break;const n=Number(buf.subarray(0,i));if(buf.length<i+1+n)break;const val=JSON.parse(buf.subarray(i+1,i+1+n));buf=buf.subarray(i+1+n);if(wait.length)wait.shift()(val);else events.push(val);}});
  const send=(obj)=>{const b=Buffer.from(JSON.stringify(obj));socket.write(Buffer.concat([Buffer.from(b.length+':'),b]));};
  const until=async(pred)=>{for(let i=0;i<30;i++){const v=await Promise.race([next(),sleep(9000).then(()=>null)]);if(!v)throw Error('fixture debugger response timed out');if(pred(v))return v;}throw Error('response not found');};
  await until(x=>x.from==='root');
  send({to:'root',type:'getRoot'});
  const root=await until(x=>x.addonsActor);
  if(process.env.BN_XPI){
    send({to:root.addonsActor,type:'installTemporaryAddon',addonPath:process.env.BN_XPI});
    const bn=await until(x=>x.from===root.addonsActor);
    if(bn.error)throw Error(bn.message);
    console.log("Better Notes fixture:",bn.addon);
  }
  send({to:root.addonsActor,type:'installTemporaryAddon',addonPath:path.join(f,'addon')});
  const result=await until(x=>x.from===root.addonsActor);
  console.log(result);
  if(result.error)throw Error(result.message);
  for(let i=0;i<350;i++){
    const resultPath=path.join(f,'profile-e','result.txt');
    if(fs.existsSync(resultPath)){
      const val=fs.readFileSync(resultPath,'utf8');if(val!=='starting'){console.log(val);if(!val.startsWith('ok'))process.exitCode=1;return;}}
    await sleep(200);
  }
  throw new Error('fixture did not produce result');
}finally{socket?.destroy();child.kill('SIGTERM');}
})().catch(e=>{console.error(e);process.exitCode=1;});
