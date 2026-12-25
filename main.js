const {app,BrowserWindow,ipcMain,dialog,shell,net,Notification,clipboard,nativeImage}=require('electron');const os=require('os'),crypto=require('crypto');
const path=require('path'),fs=require('fs'),{promisify}=require('util');
const run=promisify(require('child_process').execFile);
const ROOT=path.join(app.getPath('appData'),'.mklauncher'),CFG=path.join(ROOT,'config.json');
fs.mkdirSync(ROOT,{recursive:true});
const def={builds:[],recent:[],java:'java',ram:4096,theme:'night',javaMode:'auto',ramAuto:true,snow:true,autoUpd:false,skins:[],rpc:true,rpcId:'1586051584121503766'};
const load=()=>{
  let saved={};try{saved=JSON.parse(fs.readFileSync(CFG,'utf8'))||{}}catch{}
  const c={...def,...saved};
  // Одноразовая миграция старых конфигов: включаем RPC и задаём ID приложения,
  // если пользователь ещё не вводил собственный ID в предыдущих версиях.
  if((saved.rpcCfgV||0)<1){
    if(!String(saved.rpcId||'').trim()){c.rpc=true;c.rpcId=def.rpcId}
    c.rpcCfgV=1;
    try{fs.writeFileSync(CFG,JSON.stringify(c,null,1))}catch{}
  }
  return c;
};
let win,auth=null,amode='',lastT=0;const LOG=path.join(ROOT,'last.log');
const ps=s=>String(s).replace(/'/g,"''"),rx=s=>String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const send=(c,d)=>win&&!win.isDestroyed()&&win.webContents.send(c,d);
const LLOG=path.join(ROOT,'launcher.log');
function llog(lvl,msg){try{fs.appendFileSync(LLOG,'['+new Date().toLocaleTimeString('ru-RU')+'] '+lvl+' '+msg+'\n')}catch{}try{send('log',{lvl,msg})}catch{}}
process.on('uncaughtException',e=>llog('CRASH',(e&&e.stack)||e));
process.on('unhandledRejection',e=>llog('ERR','промис: '+((e&&e.stack)||e)));
const task=(l,p)=>{const n=Date.now();if(p!=null&&p<1&&n-lastT<90)return;lastT=n;send('task',{l,p:p==null?null:Math.min(1,p)})},taskEnd=()=>send('task',null);
const H={'User-Agent':'MKLauncher/'+app.getVersion()};
const nf=async(u,t,x={})=>{try{return await net.fetch(u,{headers:{...H,...x},signal:AbortSignal.timeout(t)})}catch(e){throw new Error('Нет связи с '+new URL(u).host+' ('+(e.cause?.code||e.message)+'). Проверь интернет или VPN')}};
const J=async(u,t=20000,x={})=>{const r=await nf(u,t,x);if(!r.ok)throw new Error(r.status+' '+u);return r.json()};
const FM=async p=>{try{return await J('https://meta.fabricmc.net/v2/'+p)}catch(e){try{return await J('https://bmclapi2.bangbang93.com/fabric-meta/v2/'+p)}catch{throw e}}};
const dl=async(u,f,t=300000,lab)=>{const r=await nf(u,t);if(!r.ok)throw new Error('Не скачалось ('+r.status+'): '+u);
  const tot=+r.headers.get('content-length')||0,parts=[];let n=0;
  if(r.body&&r.body.getReader){const rd=r.body.getReader();for(;;){const {done,value}=await rd.read();if(done)break;parts.push(Buffer.from(value));n+=value.length;if(lab)task(lab+(tot?' '+Math.round(n/tot*100)+'%':'…'),tot?n/tot:null)}}
  else parts.push(Buffer.from(await r.arrayBuffer()));
  fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,Buffer.concat(parts))};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function recSrc(name,key,src){try{const f=path.join(ROOT,'instances',path.basename(String(name)),'sources.json');let o={};try{o=JSON.parse(fs.readFileSync(f,'utf8'))}catch{}o[key]=src;fs.writeFileSync(f,JSON.stringify(o))}catch{}}
function readSrc(name){try{return JSON.parse(fs.readFileSync(path.join(ROOT,'instances',path.basename(String(name)),'sources.json'),'utf8'))}catch{return {}}}
async function unzip(z,dir){fs.mkdirSync(dir,{recursive:true});
  const t=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
  try{await run(t,['-xf',z,'-C',dir],{maxBuffer:1e8})}catch{await run('powershell',['-NoProfile','-Command',`Expand-Archive -Force '${ps(z)}' '${ps(dir)}'`])}}
const sha=(f,a)=>crypto.createHash(a).update(fs.readFileSync(f)).digest('hex');

/* ---------- железо ---------- */
function scoreHW(cores,ram,gpu){const why=[];
 const cpu=cores>=16?2.5:cores>=12?2.2:cores>=8?1.8:cores>=6?1.2:cores>=4?0.7:0.3;why.push('процессор: '+cores+' потоков');
 const rm=ram>=32?2:ram>=16?1.6:ram>=8?0.9:0.4;why.push('память: '+ram+' ГБ');
 const names=gpu.join(' ');
 const T=[[/5090|5080|5070/i,5.5,'RTX 50 series'],[/4090|4080/i,5,'RTX 40 топ'],[/4070|4060 ti|7900|7800/i,4.2,'RTX 40 / RX 7000'],[/3080|3090|6800|6900/i,4,'RTX 30 / RX 6000 топ'],[/3070|3060 ti|6700|7700|4060/i,3.4,'средняя дискретная'],[/3060|2080|2070|6600|6650|5700/i,2.6,'средне-слабая дискретная'],[/1660|1080|1070|1060|580|5600|5500/i,1.8,'слабая дискретная'],[/arc/i,2,'Intel Arc'],[/uhd|iris|radeon.*graphics|vega/i,0.8,'встроенная']];
 let g=0.5,gn='не определена';for(const [re,v,n] of T)if(re.test(names)&&v>g){g=v;gn=n}
 why.push('видеокарта: '+gn);
 return {score:Math.min(10,Math.round((cpu+rm+g)*10)/10),why}}
let HW;const hwInfo=()=>HW||(HW=(async()=>{const cp=os.cpus();let gpu=[];
  try{const {stdout}=await run('powershell',['-NoProfile','-Command','(Get-CimInstance Win32_VideoController).Name'],{timeout:15000});gpu=stdout.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)}catch{}
  const ram=Math.round(os.totalmem()/2**30*10)/10,cores=cp.length;
  const dg=gpu.some(g=>/nvidia|geforce|rtx|gtx|quadro|radeon (rx|pro|r[579])|\barc\b/i.test(g)),ig=gpu.some(g=>/intel.*(uhd|hd graphics|iris)|radeon.*graphics$|vega/i.test(g)&&!/radeon (rx|pro)/i.test(g));
  const sc=(cores>=12?2:cores>=6?1:0)+(ram>=16?2:ram>=8?1:0)+(dg?1:0),tier=sc>=4?2:sc>=2?1:0;
  const sc2=scoreHW(cores,ram,gpu);return {cpu:(cp[0]?.model||'?').trim(),cores,ram,gpu,dg,hybrid:dg&&ig,tier,score:sc2.score,why:sc2.why,rec:{ram:Math.max(2048,Math.min(Math.floor(ram)*512,[3072,6144,8192][tier])),rd:[6,10,16][tier],fps:[60,120,260][tier],gm:tier?1:0}}})());
ipcMain.handle('hw',hwInfo);
ipcMain.handle('hw:refresh',()=>{HW=undefined;return hwInfo()});
async function gpuPref(jp){try{if(process.platform!=='win32'||!(await hwInfo()).hybrid)return;
  for(const f of [jp,jp.replace(/java\.exe$/i,'javaw.exe')])await run('reg',['add','HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences','/v',f,'/t','REG_SZ','/d','GpuPreference=2;','/f'])}catch{}}
const JVM=ram=>['-XX:+IgnoreUnrecognizedVMOptions','-XX:+UseG1GC','-XX:+ParallelRefProcEnabled','-XX:MaxGCPauseMillis=50','-XX:+UnlockExperimentalVMOptions','-XX:+DisableExplicitGC','-XX:+PerfDisableSharedMem','-XX:G1NewSizePercent=30','-XX:G1MaxNewSizePercent=40','-XX:G1HeapRegionSize='+(ram>=12000?'16M':'8M'),'-XX:G1ReservePercent=20','-XX:G1HeapWastePercent=5','-XX:G1MixedGCCountTarget=4','-XX:InitiatingHeapOccupancyPercent=15','-XX:G1MixedGCLiveThresholdPercent=90','-XX:G1RSetUpdatingPauseTimePercent=5','-XX:SurvivorRatio=32','-XX:MaxTenuringThreshold=1'];

/* ---------- загрузчики и Java ---------- */
const instV=re=>{const vd=path.join(ROOT,'versions');try{const m=n=>fs.statSync(path.join(vd,n,n+'.json')).mtimeMs;return fs.readdirSync(vd).filter(n=>re.test(n)&&fs.existsSync(path.join(vd,n,n+'.json'))).sort((a,b)=>m(b)-m(a))[0]}catch{}};
async function prep(b,java){
  const mc=b.mc,lv=b.lv;let id,url;
  if(b.loader==='vanilla')return {number:mc,type:'release'};
  if(b.loader==='fabric'){
    id=lv?`fabric-loader-${lv}-${mc}`:instV(new RegExp('^fabric-loader-[^-]+-'+rx(mc)+'$'));
    if(!id){const l=(await FM('versions/loader/'+mc))[0]?.loader.version;if(!l)throw new Error('Fabric не поддерживает '+mc);id=`fabric-loader-${l}-${mc}`}
    const f=path.join(ROOT,'versions',id,id+'.json');
    if(!fs.existsSync(f)){const l=id.slice('fabric-loader-'.length,-(mc.length+1));fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(await FM(`versions/loader/${mc}/${l}/profile/json`)))}
    return {number:mc,type:'release',custom:id};
  }
  if(b.loader==='forge'){
    let v=lv;
    if(!v){const have=instV(new RegExp('^'+rx(mc)+'-forge-'));if(have)v=have.slice(mc.length+7);else{
      const p=(await J('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos;v=p[mc+'-recommended']||p[mc+'-latest'];if(!v)throw new Error('Forge не найден для '+mc)}}
    id=`${mc}-forge-${v}`;url=`https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${v}/forge-${mc}-${v}-installer.jar`;
  }else{
    let v=lv;
    if(!v){const [,mi,pa='0']=mc.split('.');const pre=mc.startsWith('1.')?`${mi}.${pa}.`:mc+'.';const have=instV(new RegExp('^neoforge-'+rx(pre)));
      if(have)v=have.slice(9);else{const vs=(await J('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge')).versions.filter(x=>x.startsWith(pre));
        v=vs.filter(x=>!/beta|alpha/.test(x)).pop()||vs.pop();if(!v)throw new Error('NeoForge не найден для '+mc)}}
    id='neoforge-'+v;url=`https://maven.neoforged.net/releases/net/neoforged/neoforge/${v}/neoforge-${v}-installer.jar`;
  }
  if(!fs.existsSync(path.join(ROOT,'versions',id,id+'.json'))){
    const inst=path.join(ROOT,'tmp',id+'.jar');await dl(url,inst,300000,'Скачиваю '+b.loader);
    task('Устанавливаю '+b.loader+'… (1–3 мин)',null);
    const lp=path.join(ROOT,'launcher_profiles.json');if(!fs.existsSync(lp))fs.writeFileSync(lp,'{"profiles":{}}');
    await run(java,['-jar',inst,'--installClient',ROOT],{maxBuffer:1e8});
  }
  return {number:mc,type:'release',custom:id};
}
async function javaMajor(mc){
  try{const j=JSON.parse(fs.readFileSync(path.join(ROOT,'versions',mc,mc+'.json'),'utf8'));if(j.javaVersion&&j.javaVersion.majorVersion)return j.javaVersion.majorVersion==16?17:j.javaVersion.majorVersion}catch{}
  try{let c={};try{c=JSON.parse(fs.readFileSync(VC,'utf8'))}catch{}
    let u=c.urls&&c.urls[mc];if(!u){const r=await Promise.any(MANI.map(x=>J(x,7000)));u=(r.versions.find(v=>v.id===mc)||{}).url}
    if(u){const j=await J(u,8000);if(j.javaVersion&&j.javaVersion.majorVersion)return j.javaVersion.majorVersion==16?17:j.javaVersion.majorVersion}}catch{}
  const [a,b=0,p=0]=mc.split('.').map(x=>parseInt(x)||0);
  if(a>=26)return 25;if(a!==1)return 21;return (b>20||(b==20&&p>=5))?21:b>=17?17:8}
async function javaFor(mc,c){
  if(c.javaMode==='custom'&&c.java)return c.java;
  const major=c.javaMode==='auto'?await javaMajor(mc):+(c.javaMode||21);
  const dir=path.join(ROOT,'java',String(major));
  const find=d=>{try{for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory()){const r=find(f);if(r)return r}else if(e.name==='java.exe')return f}}catch{}return null};
  let j=find(dir);
  if(!j){const z=path.join(ROOT,'tmp','java.zip');
    try{await dl(`https://api.adoptium.net/v3/binary/latest/${major}/ga/windows/x64/jre/hotspot/normal/eclipse`,z,600000,'Скачиваю Java '+major)}catch(e){
      const b=`https://mirrors.tuna.tsinghua.edu.cn/Adoptium/${major}/jre/x64/windows/`;
      const f=[...(await(await nf(b,20000)).text()).matchAll(/href="([^"]+\.zip)"/g)].map(x=>x[1]).pop();if(!f)throw e;await dl(b+f,z,600000,'Скачиваю Java '+major)}
    task('Распаковываю Java…',null);await unzip(z,dir);
    j=find(dir);if(!j)throw new Error('Java не распаковалась');}
  return j;}

/* ---------- конфиг, версии, вход ---------- */
ipcMain.handle('cfg:get',()=>load());
ipcMain.handle('cfg:set',(_,c)=>fs.writeFileSync(CFG,JSON.stringify({...c,shortcut:load().shortcut},null,1)));
const MANI=['https://piston-meta.mojang.com/mc/game/version_manifest_v2.json','https://launchermeta.mojang.com/mc/game/version_manifest_v2.json','https://bmclapi2.bangbang93.com/mc/game/version_manifest_v2.json'];
const FB=['1.21.10','1.21.8','1.21.4','1.21.1','1.20.6','1.20.4','1.20.1','1.19.4','1.18.2','1.17.1','1.16.5','1.12.2','1.8.9'],VC=path.join(ROOT,'versions.json');
ipcMain.handle('mc:versions',async(_,fast)=>{let c=null;try{c=JSON.parse(fs.readFileSync(VC,'utf8'))}catch{}
  if(fast)return {ok:!!c,list:c?c.list:FB,snaps:c&&c.snaps||[]};
  if(c&&Date.now()-c.t<6*3600e3&&c.snaps)return {ok:true,list:c.list,snaps:c.snaps};
  try{const r=await Promise.any(MANI.map(u=>J(u,7000)));
    const rel=r.versions.filter(v=>v.type==='release'),list=rel.map(v=>v.id),urls=Object.fromEntries(rel.map(v=>[v.id,v.url])),snaps=r.versions.filter(v=>v.type==='snapshot').slice(0,24).map(v=>v.id);
    fs.writeFileSync(VC,JSON.stringify({t:Date.now(),list,urls,snaps}));return {ok:true,list,snaps}}
  catch{return {ok:!!c,list:c?c.list:FB,snaps:c&&c.snaps||[]}}});
const LIC=path.join(ROOT,'loaders.json');
ipcMain.handle('loaders',async()=>{let o={};try{o=JSON.parse(fs.readFileSync(LIC,'utf8'))}catch{}
  if(!o.fabric||!o.quilt){try{for(const l of await J('https://api.modrinth.com/v2/tag/loader',8000))if(['fabric','forge','neoforge','quilt'].includes(l.name)&&/^<svg[\s\S]*<\/svg>\s*$/.test(l.icon||'')&&!/<script|\son\w+\s*=/i.test(l.icon))o[l.name]=l.icon;fs.writeFileSync(LIC,JSON.stringify(o))}catch{}}
  return o});
ipcMain.handle('auth:out',()=>{auth=null;amode='';return true});
ipcMain.handle('auth:ms',async()=>{const {Auth}=require('msmc');const x=await new Auth('select_account').launch('electron');const m=await x.getMinecraft();auth=m.mclc();amode='ms';return {name:m.profile.name,mode:'ms'}});
ipcMain.handle('auth:off',async(_,n)=>{const {Authenticator}=require('minecraft-launcher-core');auth=await Promise.resolve(Authenticator.getAuth(n));amode='offline';return {name:n,mode:'offline'}});
ipcMain.handle('java:pick',async()=>{const r=await dialog.showOpenDialog(win,{properties:['openFile']});return r.canceled?null:r.filePaths[0]});
ipcMain.handle('win',(_,a)=>{a==='min'?win.minimize():a==='max'?(win.isMaximized()?win.unmaximize():win.maximize()):win.close()});

/* ---------- какие версии поддерживает загрузчик ---------- */
const LVC=path.join(ROOT,'lvcache.json');
ipcMain.handle('loader:versions',async(_,loader)=>{
  let c={};try{c=JSON.parse(fs.readFileSync(LVC,'utf8'))}catch{}
  if(c[loader]&&Date.now()-c[loader].t<6*3600e3)return c[loader].list;
  let list=null;
  try{
    if(loader==='fabric')list=(await FM('versions/game')).filter(x=>x.stable).map(x=>x.version);
    else if(loader==='forge'){const p=(await J('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos;list=[...new Set(Object.keys(p).map(k=>k.replace(/-(recommended|latest)$/,'')).filter(v=>/^\d+\.\d+(\.\d+)?$/.test(v)))]}
    else if(loader==='neoforge'){const set=new Set();for(const v of (await J('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge')).versions){const m=v.match(/^(\d+)\.(\d+)\./);if(!m)continue;const a=+m[1],b=+m[2];set.add(a>=26?a+'.'+b:(b==0?'1.'+a:'1.'+a+'.'+b))}list=[...set]}
  }catch{}
  if(list&&list.length){c[loader]={t:Date.now(),list};try{fs.writeFileSync(LVC,JSON.stringify(c))}catch{}return list}
  return c[loader]?c[loader].list:null});

/* ---------- моды: Modrinth ---------- */
const KPT={mods:'mod',resourcepacks:'resourcepack',shaders:'shader'},KDIR={mods:'mods',resourcepacks:'resourcepacks',shaders:'shaderpacks'};
const MRI=(o,q)=>({downloads:'downloads',follows:'follows',newest:'newest',updated:'updated',relevance:'relevance'}[o&&o.sort])||(q?'relevance':'downloads');
const catFacets=o=>((o&&o.cats)||[]).filter(c=>/^[\w-]+$/.test(c)).map(c=>['categories:'+c]);
ipcMain.handle('mod:search',async(_,q,b,opt)=>{opt=opt||{};
  const kind=opt.kind||'mods',f=[['project_type:'+(KPT[kind]||'mod')],['versions:'+b.mc],...(kind==='mods'?[['categories:'+b.loader]]:[]),...catFacets(opt)];
  const r=await J('https://api.modrinth.com/v2/search?limit=20&offset='+(+opt.offset||0)+'&index='+MRI(opt,q)+'&query='+encodeURIComponent(q)+'&facets='+encodeURIComponent(JSON.stringify(f)));
  return {hits:r.hits,total:r.total_hits||r.hits.length}});
const CTC=path.join(ROOT,'cats.json');
ipcMain.handle('tag:cats',async()=>{let c=null;try{c=JSON.parse(fs.readFileSync(CTC,'utf8'))}catch{}
  if(c&&c.t&&Date.now()-c.t<7*864e5&&c.mod&&c.mod.length&&c.shader)return {mod:c.mod,modpack:c.modpack||[],resourcepack:c.resourcepack||[],shader:c.shader||[]};
  try{const a=await J('https://api.modrinth.com/v2/tag/category',10000),safe=x=>/^<svg[\s\S]*<\/svg>\s*$/.test(x||'')&&!/<script|\son\w+\s*=/i.test(x),pick=t=>a.filter(x=>x.project_type===t&&x.header==='categories').map(x=>({name:x.name,icon:safe(x.icon)?x.icon:''}));
    const o={t:Date.now(),mod:pick('mod'),modpack:pick('modpack'),resourcepack:pick('resourcepack'),shader:pick('shader')};if(o.mod.length)fs.writeFileSync(CTC,JSON.stringify(o));return {mod:o.mod,modpack:o.modpack,resourcepack:o.resourcepack,shader:o.shader}}catch{return {mod:[],modpack:[],resourcepack:[],shader:[]}}});
const modGet=async(id,b)=>(await J(`https://api.modrinth.com/v2/project/${id}/version?game_versions=${encodeURIComponent(JSON.stringify([b.mc]))}&loaders=${encodeURIComponent(JSON.stringify([b.loader]))}`))[0];
async function modPut(id,b,seen,depth){
  if(seen.has(id))return null;seen.add(id);
  const v=await modGet(id,b);if(!v)return null;
  const f=v.files.find(x=>x.primary)||v.files[0];
  const out=path.join(ROOT,'instances',b.name,'mods',f.filename);
  if(!fs.existsSync(out))await dl(f.url,out,300000,'Мод '+f.filename);
  recSrc(b.name,'mods/'+f.filename,'mr');
  const deps=[];
  if(depth<3)for(const d of v.dependencies||[])if(d.dependency_type==='required'&&d.project_id){try{const r=await modPut(d.project_id,b,seen,depth+1);if(r){deps.push(r.file)}}catch{}}
  return {file:f.filename,ver:v.version_number,deps};}
ipcMain.handle('mod:install',async(_,id,b)=>{try{const r=await modPut(id,b,new Set(),0);if(!r)throw new Error('Нет версии мода для этой сборки');return r}finally{taskEnd()}});
const PERF={fabric:['sodium','iris','lithium','ferrite-core','modernfix','immediatelyfast','entityculling'],neoforge:['sodium','ferrite-core','modernfix','immediatelyfast'],forge:['embeddium','ferrite-core','modernfix']};
ipcMain.handle('perf:install',async(_,b,tier)=>{try{const list=(PERF[b.loader]||[]).filter(s=>tier>=2?!['entityculling','ferrite-core'].includes(s):true),ok=[],skip=[];let i=0;
  for(const s of list){task('Оптимизация: '+s,i/list.length);try{(await modPut(s,b,new Set(),0))?ok.push(s):skip.push(s)}catch{skip.push(s)}i++}return {ok,skip}}finally{taskEnd()}});

/* ---------- моды: CurseForge ---------- */
const CFL={forge:1,fabric:4,quilt:5,neoforge:6};
const CFB='xi9fxXNfAVJ9WCZ+JuJJBbmr6EAlSfanZ+pFIhxHnAFBJc2JHDZQclOUsOMyZIpWfC/k7dgcJA7sStQG0LCYEoOK2O+1UigVF+lce/0oufvGQhQB1RZ1rg==';
function cfKey(){try{const b=Buffer.from(CFB,'base64'),d=crypto.createDecipheriv('aes-256-gcm',crypto.createHash('sha256').update('MKLauncher::cf::v1').digest(),b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8')}catch{return ''}}
async function CF(p){const c=load(),k=(c.cfKey||'').trim()||cfKey(),px=(c.cfProxy||'').trim().replace(/\/+$/,'');if(!k&&!px)throw new Error('CurseForge сейчас недоступен');
  const r=await nf((px||'https://api.curseforge.com')+'/v1'+p,20000,px?{Accept:'application/json'}:{'x-api-key':k,Accept:'application/json'});
  if(r.status===403||r.status===401)throw new Error('CurseForge сейчас недоступен (код '+r.status+')');if(!r.ok)throw new Error('CurseForge ответил '+r.status);return r.json()}
const CFS={auto:2,relevance:2,follows:2,downloads:6,updated:3,newest:11},CFC={mods:6,resourcepacks:12,shaders:6552,worlds:17};
ipcMain.handle('cf:search',async(_,q,b,opt)=>{opt=opt||{};const kind=opt.kind||'mods';
  const d=await CF(`/mods/search?gameId=432&classId=${CFC[kind]||6}&pageSize=20&index=${+opt.offset||0}&sortField=${CFS[opt.sort]||2}&sortOrder=desc&gameVersion=${encodeURIComponent(b.mc)}${kind==='mods'?'&modLoaderType='+CFL[b.loader]:''}&searchFilter=${encodeURIComponent(q)}`);
  return {hits:d.data.map(m=>({project_id:m.id,title:m.name,description:m.summary,icon_url:m.logo&&m.logo.thumbnailUrl,downloads:m.downloadCount,author:(m.authors&&m.authors[0]&&m.authors[0].name)||'',categories:(m.categories||[]).map(c=>c.slug).concat(kind==='mods'?[b.loader]:[])})),total:(d.pagination&&d.pagination.totalCount)||d.data.length}});
async function cfPut(id,b,seen,depth){
  if(seen.has(id))return null;seen.add(id);
  const d=await CF(`/mods/${id}/files?gameVersion=${encodeURIComponent(b.mc)}&modLoaderType=${CFL[b.loader]}&pageSize=10`);
  const f=(d.data||[]).find(x=>x.isAvailable!==false);if(!f)return null;
  const url=f.downloadUrl||`https://edge.forgecdn.net/files/${Math.floor(f.id/1000)}/${f.id%1000}/${encodeURIComponent(f.fileName)}`;
  const out=path.join(ROOT,'instances',b.name,'mods',f.fileName);
  if(!fs.existsSync(out))await dl(url,out,300000,'Мод '+f.fileName);recSrc(b.name,'mods/'+f.fileName,'cf');
  const deps=[];if(depth<3)for(const x of f.dependencies||[])if(x.relationType===3){try{const r=await cfPut(x.modId,b,seen,depth+1);if(r)deps.push(r.file)}catch{}}
  return {file:f.fileName,ver:f.displayName||f.fileName,deps};}
async function cfPutKind(id,b,kind){const d=await CF(`/mods/${id}/files?gameVersion=${encodeURIComponent(b.mc)}&pageSize=10`),f=(d.data||[]).find(x=>x.isAvailable!==false);if(!f)return null;
  const url=f.downloadUrl||`https://edge.forgecdn.net/files/${Math.floor(f.id/1000)}/${f.id%1000}/${encodeURIComponent(f.fileName)}`;
  if(kind==='worlds'){const tmp=path.join(ROOT,'tmp','world');fs.rmSync(tmp,{recursive:true,force:true});const z=path.join(tmp,'w.zip');await dl(url,z,600000,'Скачиваю карту');task('Распаковываю карту…',null);const x=path.join(tmp,'x');await unzip(z,x);
    const find=(dir,dep)=>{if(fs.existsSync(path.join(dir,'level.dat')))return dir;if(dep>2)return null;for(const e of fs.readdirSync(dir,{withFileTypes:true}))if(e.isDirectory()){const r=find(path.join(dir,e.name),dep+1);if(r)return r}return null};
    const root=find(x,0);if(!root)throw new Error('в архиве не найден мир (level.dat)');
    let nm=(root===x?(f.displayName||'World'):path.basename(root)).replace(/[<>:"/\\|?*]/g,'').trim().slice(0,40)||'World';const saves=path.join(instDir(b.name),'saves');fs.mkdirSync(saves,{recursive:true});let n=nm,i=2;while(fs.existsSync(path.join(saves,n)))n=nm+' '+i++;
    fs.cpSync(root,path.join(saves,n),{recursive:true});fs.rmSync(tmp,{recursive:true,force:true});return {file:n,ver:f.displayName||'',deps:[]}}
  const out=path.join(instDir(b.name),KDIR[kind],f.fileName);if(!fs.existsSync(out))await dl(url,out,300000,'Скачиваю '+f.fileName);recSrc(b.name,KDIR[kind]+'/'+f.fileName,'cf');return {file:f.fileName,ver:f.displayName||f.fileName,deps:[]}}
ipcMain.handle('cf:install',async(_,id,b,kind)=>{try{const r=(kind&&kind!=='mods')?await cfPutKind(id,b,kind):await cfPut(id,b,new Set(),0);if(!r)throw new Error('Нет файла для этой сборки');return r}finally{taskEnd()}});

/* ---------- содержимое сборки ---------- */
const instDir=name=>path.join(ROOT,'instances',path.basename(String(name)));
function listKind(name,kind){const d=path.join(instDir(name),KDIR[kind]||'mods'),out=[];
  try{for(const e of fs.readdirSync(d,{withFileTypes:true})){
    if(kind==='mods'){if(!e.isFile()||!/\.jar(\.disabled)?$/i.test(e.name))continue}
    else{if(e.name==='MKSkin'||e.name.startsWith('.'))continue;if(e.isFile()&&!/\.zip$/i.test(e.name))continue}
    const st=fs.statSync(path.join(d,e.name));out.push({file:e.name,size:e.isFile()?st.size:0,mtime:st.mtimeMs,dir:e.isDirectory(),enabled:!/\.disabled$/i.test(e.name)})}}catch{}
  return out.sort((a,b)=>a.file.localeCompare(b.file,'en',{sensitivity:'base'}))}
function listWorlds(name){const d=path.join(instDir(name),'saves'),out=[];
  try{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(!e.isDirectory())continue;const lv=path.join(d,e.name,'level.dat');if(fs.existsSync(lv))out.push({file:e.name,size:0,mtime:fs.statSync(lv).mtimeMs,dir:true,enabled:true})}}catch{}
  return out.sort((a,b)=>b.mtime-a.mtime)}
ipcMain.handle('inst:list',(_,name,kind)=>kind==='worlds'?listWorlds(name):listKind(name,kind));
async function mrPost(u,body){const r=await net.fetch(u,{method:'POST',headers:{...H,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)}).catch(()=>{throw new Error('Нет связи с '+new URL(u).host)});if(!r.ok)throw new Error('Modrinth ответил '+r.status);return r.json()}
const sha1f=f=>new Promise((res,rej)=>{const h=crypto.createHash('sha1');fs.createReadStream(f).on('data',d=>h.update(d)).on('end',()=>res(h.digest('hex'))).on('error',rej)});
const KLDF=(b,kind)=>kind==='mods'?[b.loader]:kind==='resourcepacks'?['minecraft']:['iris','optifine','canvas','vanilla'];
ipcMain.handle('inst:meta',async(_,name,kind,b)=>{
  const items=listKind(name,kind).filter(x=>!x.dir),d=path.join(instDir(name),KDIR[kind]||'mods'),hs={};
  await Promise.all(items.map(async x=>{try{hs[x.file]=await sha1f(path.join(d,x.file))}catch{}}));
  const hashes=Object.values(hs);if(!hashes.length)return {};
  let vm={};try{vm=await mrPost('https://api.modrinth.com/v2/version_files',{hashes,algorithm:'sha1'})}catch{return {}}
  const pids=[...new Set(Object.values(vm).map(v=>v.project_id))],pm={};
  if(pids.length){try{for(const p of await J('https://api.modrinth.com/v2/projects?ids='+encodeURIComponent(JSON.stringify(pids)),15000))pm[p.id]=p}catch{}}
  const out={};for(const [file,h] of Object.entries(hs)){const v=vm[h];if(!v)continue;const p=pm[v.project_id]||{};out[file]={project_id:v.project_id,slug:p.slug||'',title:p.title||v.name,icon:p.icon_url||'',desc:p.description||'',version:v.version_number,vid:v.id}}
  if(b){try{const up=await mrPost('https://api.modrinth.com/v2/version_files/update',{hashes,algorithm:'sha1',loaders:KLDF(b,kind),game_versions:[b.mc]});
    for(const [file,h] of Object.entries(hs)){const u=up[h],o=out[file];if(u&&o&&u.id!==o.vid){const f=u.files.find(x=>x.primary)||u.files[0];o.update={vid:u.id,version:u.version_number,url:f.url,filename:f.filename}}}}catch{}}
  const srcs=readSrc(name);for(const it of items){const k=(KDIR[kind]||'mods')+'/'+it.file;out[it.file]=Object.assign({},out[it.file]||{},{src:srcs[k]||(out[it.file]?'mr':'')})}
  return out});
ipcMain.handle('inst:update',async(_,name,kind,items)=>{try{const d=path.join(instDir(name),KDIR[kind]||'mods');let n=0;
  for(const it of items||[]){if(!/^https:\/\/cdn\.modrinth\.com\//.test(it.url||''))continue;const old=path.join(d,path.basename(it.file)),dis=/\.disabled$/i.test(it.file),nw=path.join(d,path.basename(it.filename)+(dis?'.disabled':''));
    task('Обновляю '+it.filename,n/items.length);await dl(it.url,nw);if(old!==nw)fs.rmSync(old,{force:true});n++}return n}finally{taskEnd()}});
ipcMain.handle('inst:toggle',(_,name,file)=>{const f=path.join(instDir(name),'mods',path.basename(String(file))),en=!/\.disabled$/i.test(f);fs.renameSync(f,en?f+'.disabled':f.replace(/\.disabled$/i,''));return true});
ipcMain.handle('inst:remove',async(_,name,kind,file)=>{const f=path.join(instDir(name),kind==='worlds'?'saves':(KDIR[kind]||'mods'),path.basename(String(file)));try{await shell.trashItem(f)}catch{fs.rmSync(f,{recursive:true,force:true})}return true});
ipcMain.handle('inst:folder',(_,name,kind)=>{const d=path.join(instDir(name),kind==='worlds'?'saves':(KDIR[kind]||''));fs.mkdirSync(d,{recursive:true});return shell.openPath(d)});
ipcMain.handle('build:rename',(_,a,b)=>{const from=instDir(a),to=instDir(b);if(from===to)return true;if(fs.existsSync(to))throw new Error('Сборка с таким названием уже есть');if(fs.existsSync(from))fs.renameSync(from,to);return true});
async function putKind(id,b,kind){const v=(await J(`https://api.modrinth.com/v2/project/${id}/version?game_versions=${encodeURIComponent(JSON.stringify([b.mc]))}&loaders=${encodeURIComponent(JSON.stringify(KLDF(b,kind)))}`))[0];if(!v)return null;
  const f=v.files.find(x=>x.primary)||v.files[0],out=path.join(instDir(b.name),KDIR[kind],f.filename);if(!fs.existsSync(out))await dl(f.url,out,300000,'Скачиваю '+f.filename);recSrc(b.name,KDIR[kind]+'/'+f.filename,'mr');return {file:f.filename,ver:v.version_number,deps:[]}}
ipcMain.handle('inst:add',async(_,id,b,kind)=>{try{const r=kind==='mods'?await modPut(id,b,new Set(),0):await putKind(id,b,kind);if(!r)throw new Error('Нет версии для этой сборки');return r}finally{taskEnd()}});
ipcMain.handle('perf:info',async(_,b)=>{const slugs=PERF[b.loader]||[];if(!slugs.length)return [];let ps=[];try{ps=await J('https://api.modrinth.com/v2/projects?ids='+encodeURIComponent(JSON.stringify(slugs)),15000)}catch{}
  const by={};for(const p of ps)by[p.slug]=p;return slugs.map(sl=>({slug:sl,title:(by[sl]&&by[sl].title)||sl,icon:(by[sl]&&by[sl].icon_url)||'',desc:(by[sl]&&by[sl].description)||''}))});

/* ---------- сборки Modrinth (.mrpack) ---------- */
ipcMain.handle('pack:search',async(_,q,opt)=>{opt=opt||{};
  const f=[['project_type:modpack'],['categories:fabric','categories:forge','categories:neoforge'],...catFacets(opt)];
  const r=await J('https://api.modrinth.com/v2/search?limit=20&offset='+(+opt.offset||0)+'&index='+MRI(opt,q)+'&query='+encodeURIComponent(q)+'&facets='+encodeURIComponent(JSON.stringify(f)));
  return {hits:r.hits,total:r.total_hits||r.hits.length}});
ipcMain.handle('pack:install',async(_,id,title)=>{try{
  task('Ищу версию сборки…',null);
  const vs=await J(`https://api.modrinth.com/v2/project/${id}/version`);
  const v=vs.find(x=>x.version_type==='release')||vs[0];if(!v)throw new Error('у сборки нет версий');
  const f=v.files.find(x=>x.primary)||v.files[0];
  const tmp=path.join(ROOT,'tmp','pack');fs.rmSync(tmp,{recursive:true,force:true});fs.mkdirSync(tmp,{recursive:true});
  const z=path.join(tmp,'p.zip');await dl(f.url,z,600000,'Скачиваю сборку');
  task('Распаковываю…',null);const x=path.join(tmp,'x');await unzip(z,x);
  const idx=JSON.parse(fs.readFileSync(path.join(x,'modrinth.index.json'),'utf8')),d=idx.dependencies||{},mc=d.minecraft;
  let loader,lv;if(d['fabric-loader']){loader='fabric';lv=d['fabric-loader']}else if(d.neoforge){loader='neoforge';lv=d.neoforge}else if(d.forge){loader='forge';lv=d.forge}else throw new Error('эта сборка для Quilt или другого загрузчика — пока не поддерживается');
  if(!mc)throw new Error('в сборке не указана версия Minecraft');
  const cfg=load(),base=(title||idx.name||'Сборка').replace(/[^\w\- а-яА-ЯёЁ]/g,'').trim()||'Сборка';
  let n=base,i=2;while(cfg.builds.some(b=>b.name===n)||fs.existsSync(path.join(ROOT,'instances',n)))n=base+' '+i++;
  const dir=path.join(ROOT,'instances',n);fs.mkdirSync(dir,{recursive:true});
  const files=(idx.files||[]).filter(f=>!(f.env&&f.env.client==='unsupported')),q=[...files],dirR=path.resolve(dir)+path.sep;let done=0;
  const worker=async()=>{while(q.length){const f=q.shift(),out=path.resolve(dir,f.path);if(!out.startsWith(dirR))continue;
    const h=f.hashes&&f.hashes.sha1;
    if(!fs.existsSync(out)||(h&&sha(out,'sha1')!==h)){let ok=false,last;for(const u of f.downloads||[]){try{await dl(u,out);if(!h||sha(out,'sha1')===h){ok=true;break}}catch(e){last=e}}
      if(!ok)throw new Error('не скачался файл '+f.path+(last?': '+last.message:''))}
    done++;task(`Сборка «${n}»: ${done}/${files.length}`,done/files.length)}};
  await Promise.all(Array.from({length:6},worker));
  for(const o of ['overrides','client-overrides']){const s=path.join(x,o);if(fs.existsSync(s))fs.cpSync(s,dir,{recursive:true,force:true})}
  fs.rmSync(tmp,{recursive:true,force:true});
  return {name:n,mc,loader,lv};
}finally{taskEnd()}});
ipcMain.handle('build:rm',(_,name)=>{fs.rmSync(path.join(ROOT,'instances',path.basename(String(name))),{recursive:true,force:true});return true});

/* ---------- статистика ---------- */
const STF=path.join(ROOT,'stats.json');
const emptyStats=()=>({first:Date.now(),sessions:0,total:0,builds:{},days:{}});
const stats=()=>{try{return JSON.parse(fs.readFileSync(STF,'utf8'))}catch{const s=emptyStats();try{fs.writeFileSync(STF,JSON.stringify(s))}catch{}return s}};
const dayKey=(t=Date.now())=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
function addPlay(name,sec,ns){try{const s=stats();s.total=(s.total||0)+sec;const b=s.builds[name]||(s.builds[name]={sec:0,sessions:0,last:0});b.sec+=sec;b.last=Date.now();
  if(ns){s.sessions=(s.sessions||0)+1;b.sessions++}const k=dayKey();s.days[k]=(s.days[k]||0)+sec;
  const ks=Object.keys(s.days).sort();while(ks.length>120)delete s.days[ks.shift()];fs.writeFileSync(STF,JSON.stringify(s))}catch{}}
ipcMain.handle('stats:get',()=>stats());
ipcMain.handle('stats:reset',()=>{fs.writeFileSync(STF,JSON.stringify(emptyStats()));return true});

/* ---------- запуск игры ---------- */
const SKIN=path.join(ROOT,'skin.png'),SKN=['alex','ari','efe','kai','makena','noor','steve','sunny','zuri'];
const PNGSIG='89504e470d0a1a0a';
const pngDims=b=>{if(b.length<33||b.subarray(0,8).toString('hex')!==PNGSIG)throw new Error('это не PNG-файл');return [b.readUInt32BE(16),b.readUInt32BE(20)]};
const packFmt=mc=>{if(!mc.startsWith('1.'))return 34;const [,mi,pa='0']=mc.split('.');const m=+mi,p=+pa;
  if(m<=8)return 1;if(m<=10)return 2;if(m<=12)return 3;if(m<=14)return 4;if(m==15)return 5;if(m==16)return p>=2?6:5;if(m==17)return 7;if(m==18)return 8;
  if(m==19)return p>=4?13:p>=3?12:9;if(m==20)return p>=5?32:p>=3?22:p>=2?18:15;
  if(m==21)return p>=9?69:p>=7?64:p>=6?63:p>=5?55:p>=4?46:p>=2?42:34;return 99};
function skinPack(dir,mc,on,src=SKIN){try{
  const pk=path.join(dir,'resourcepacks','MKSkin'),id=(mc.startsWith('1.')&&+mc.split('.')[1]<=12)?'MKSkin':'file/MKSkin',op=path.join(dir,'options.txt');
  fs.rmSync(pk,{recursive:true,force:true});
  if(on){const png=fs.readFileSync(src),w=(n,b)=>{const f=path.join(pk,'assets','minecraft','textures','entity',...n.split('/'));fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,b)};
    fs.mkdirSync(pk,{recursive:true});fs.writeFileSync(path.join(pk,'pack.mcmeta'),JSON.stringify({pack:{description:'MKLauncher skin',pack_format:packFmt(mc),supported_formats:{min_inclusive:1,max_inclusive:1000},min_format:1,max_format:1000}}));
    w('steve.png',png);w('alex.png',png);for(const n of SKN){w('player/wide/'+n+'.png',png);w('player/slim/'+n+'.png',png)}}
  if(!on&&!fs.existsSync(op))return;
  let t=fs.existsSync(op)?fs.readFileSync(op,'utf8'):'';
  for(const key of ['resourcePacks','incompatibleResourcePacks']){
    const re=new RegExp('^'+key+':(.*)$','m'),m=t.match(re);let arr;try{arr=JSON.parse(m?m[1]:'[]')}catch{arr=[]}
    if(!Array.isArray(arr))arr=[];arr=arr.filter(x=>x!==id);if(on)arr.push(id);
    const line=key+':'+JSON.stringify(arr);t=m?t.replace(re,()=>line):(t&&!t.endsWith('\n')?t+'\n':t)+line+'\n'}
  fs.writeFileSync(op,t)}catch{}}

/* ---------- скин в игре (офлайн): локальный сервер + authlib-injector ---------- */
const FLG=path.join(ROOT,'flags.json'),flags=()=>{try{return JSON.parse(fs.readFileSync(FLG,'utf8'))}catch{return {}}};
let SS=null;const stopSS=()=>{try{SS&&SS.close()}catch{}SS=null};
function skKeys(){const KP=path.join(ROOT,'skinkey.json');let k;try{k=JSON.parse(fs.readFileSync(KP,'utf8'))}catch{}
  if(!k||!k.privateKey){k=crypto.generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});fs.writeFileSync(KP,JSON.stringify(k))}return k}
async function skinServer(png,model,uuid,name){
  stopSS();const keys=skKeys(),hash=crypto.createHash('sha256').update(png).digest('hex'),norm=x=>String(x).replace(/-/g,'').toLowerCase(),id=norm(uuid);let port=0;
  const srv=require('http').createServer((req,res)=>{try{
    const u=new URL(req.url,'http://x'),p=u.pathname,json=(o,s=200)=>{res.writeHead(s,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(o))};
    if(p==='/'||p==='')return json({meta:{serverName:'MKLauncher',implementationName:'MKLauncher',implementationVersion:'1.0'},skinDomains:['127.0.0.1','localhost'],signaturePublickey:keys.publicKey});
    const m=p.match(/^\/sessionserver\/session\/minecraft\/profile\/([^/]+)$/);
    if(m){if(norm(m[1])!==id){res.writeHead(204);return res.end()}
      const tex={timestamp:Date.now(),profileId:id,profileName:name,textures:{SKIN:Object.assign({url:`http://127.0.0.1:${port}/textures/${hash}.png`},model==='slim'?{metadata:{model:'slim'}}:{})}};
      const val=Buffer.from(JSON.stringify(tex)).toString('base64');
      return json({id,name,properties:[{name:'textures',value:val,signature:crypto.createSign('RSA-SHA1').update(val).sign(keys.privateKey,'base64')}]})}
    if(p==='/textures/'+hash+'.png'){res.writeHead(200,{'Content-Type':'image/png'});return res.end(png)}
    res.writeHead(404);res.end()}catch{try{res.writeHead(500);res.end()}catch{}}});
  await new Promise((r,j)=>{srv.once('error',j);srv.listen(0,'127.0.0.1',r)});port=srv.address().port;SS=srv;return port}
async function injectorJar(){
  const f=path.join(ROOT,'authlib-injector.jar'),good=()=>{try{const b=fs.readFileSync(f);return b.length>50000&&b[0]===0x50&&b[1]===0x4b}catch{return false}};
  if(good())return f;
  for(const s of ['https://authlib-injector.yushi.moe/artifact/latest.json','https://bmclapi2.bangbang93.com/mirrors/authlib-injector/artifact/latest.json']){
    try{const j=await J(s,10000);if(j.download_url){await dl(j.download_url,f,120000,'Скачиваю модуль скинов');if(good())return f}}catch{}}
  try{await dl('https://github.com/yushijinhun/authlib-injector/releases/download/v1.2.5/authlib-injector-1.2.5.jar',f,120000,'Скачиваю модуль скинов');if(good())return f}catch{}
  try{fs.unlinkSync(f)}catch{}return null}
function safeJar(f){if(!/[^\x20-\x7E]/.test(f))return f;try{const d=path.join(process.env.ProgramData||'C:\\ProgramData','MKLauncher'),t=path.join(d,'authlib-injector.jar');fs.mkdirSync(d,{recursive:true});fs.copyFileSync(f,t);return t}catch{return f}}
ipcMain.handle('launch',async(_,b)=>{
  if(!auth)throw new Error('Сначала войдите в аккаунт');if(!b.mc)throw new Error('У сборки нет версии — удали её и создай заново');
  const c=load();let started=false,inj=false,t0=0,alive=true,pl=null;const fin=()=>{if(alive){alive=false;playing=Math.max(0,playing-1)}};playing++;
  const startPlay=()=>{pl={t:Date.now(),acc:0};addPlay(b.name,0,true);pl.iv=setInterval(()=>{pl.acc+=30;addPlay(b.name,30)},30000)};
  const endPlay=()=>{if(!pl)return;clearInterval(pl.iv);addPlay(b.name,Math.max(0,(Date.now()-pl.t)/1000-pl.acc));pl=null};
  try{
    task('Подготовка…',null);
    const jp=await javaFor(b.mc,c),version=await prep(b,jp),hw=await hwInfo();
    const dir=path.join(ROOT,'instances',b.name);fs.mkdirSync(dir,{recursive:true});
    const op=path.join(dir,'options.txt');
    if(!fs.existsSync(op)){const r=c.rd?{rd:c.rd,fps:c.fps,gm:c.gm}:hw.rec;let t=`renderDistance:${r.rd}\n`;if(hw.tier===0)t+='particles:2\nentityShadows:false\nbiomeBlendRadius:1\nmipmapLevels:2\n';fs.writeFileSync(op,t)}
    const bsk=b.skinId?(c.skins||[]).find(x=>x.id===b.skinId):null,skSrc=bsk?skinFile(bsk.id):SKIN;
    const wantSkin=amode==='offline'&&(!!c.skinFile||!!bsk)&&fs.existsSync(skSrc);
    skinPack(dir,b.mc,wantSkin,skSrc);
    try{fs.writeFileSync(LOG,'')}catch{}const wl=t=>{try{fs.appendFileSync(LOG,String(t).trim()+'\n')}catch{}};
    let jvm=JVM(0);
    const mods=(()=>{try{return fs.readdirSync(path.join(dir,'mods')).filter(f=>/\.jar$/i.test(f)).length}catch{return 0}})();
    let ram=c.ram||4096;if(c.ramAuto!==false)ram=Math.max(2048,Math.min(mods>150?8192:mods>60?6144:mods>0?4096:3072,Math.floor(os.totalmem()/2**20*.6)));if(b.ram)ram=+b.ram;
    if(c.gpuAuto!==false)await gpuPref(jp);
    jvm=JVM(ram);
    {const sa=t=>String(t||'').split(/\s+/).filter(x=>/^-/.test(x)&&x.length<200);jvm=(c.jvmMode==='min'?['-XX:+IgnoreUnrecognizedVMOptions','-XX:+UseG1GC']:jvm).concat(sa(c.jvmArgs))}
    const ga=String(c.gameArgs||'').trim().split(/\s+/).filter(Boolean),wnd=c.fullscreen?{fullscreen:true}:(+c.resW>0&&+c.resH>0?{width:+c.resW,height:+c.resH}:null);
    if(wantSkin&&!flags().noInj){try{task('Подготавливаю скин…',null);const jar=await injectorJar();
      if(jar){const port=await skinServer(fs.readFileSync(skSrc),bsk?bsk.model:c.skinModel,auth.uuid,auth.name);jvm=['-javaagent:'+safeJar(jar)+'=http://127.0.0.1:'+port,'-Dauthlibinjector.noShowServerName',...jvm];inj=true;wl('skin server on port '+port)}
      else wl('authlib-injector недоступен, скин только через ресурспак')}catch(e){wl('skin injector error: '+e.message)}}
    const {Client}=require('minecraft-launcher-core'),cl=new Client();
    cl.on('progress',e=>task(`Загрузка файлов игры: ${e.task}/${e.total}`,e.total?e.task/e.total:null));
    cl.on('debug',wl);
    cl.on('data',d=>{wl(d);if(/authlib-injector/i.test(String(d)))wl('>>> модуль скинов подключён');if(!started){started=true;startPlay();taskEnd();send('prog','Игра запущена ✔');send('game',{s:'start',name:b.name});try{if(c.afterLaunch==='minimize'&&win)win.minimize();else if(c.afterLaunch==='close')setTimeout(()=>app.quit(),2500)}catch{}}});
    cl.on('close',k=>{endPlay();fin();try{if(c.afterLaunch==='minimize'&&win){win.restore();win.show()}}catch{}setTimeout(bgCheck,4000);stopSS();if(inj&&k&&Date.now()-t0<30000){try{fs.writeFileSync(FLG,JSON.stringify({...flags(),noInj:true}))}catch{}send('note','Игра не запустилась с модулем скинов — отключил его. Скин останется через ресурспак. Запусти ещё раз.')}taskEnd();send('prog','Игра закрыта (код '+k+')'+(k?' — лог: '+LOG:''));if(k)llog('ERR','игра закрылась с кодом '+k+' (лог игры: '+LOG+')');send('game',{s:'stop',name:b.name})});
    task('Запускаю игру…',null);t0=Date.now();
    const p=await cl.launch({authorization:auth,root:ROOT,javaPath:jp,version,memory:{max:ram+'M',min:Math.max(1024,Math.floor(ram/2))+'M'},customArgs:jvm,customLaunchArgs:ga,detached:true,...(wnd?{window:wnd}:{}),overrides:{gameDirectory:dir}});
    if(!p)throw new Error('Не удалось запустить (проверь путь к Java)');
  }catch(e){llog('ERR','запуск: '+((e&&e.stack)||(e&&e.message)||e));endPlay();fin();stopSS();taskEnd();send('game',{s:'stop',name:b.name});throw e}
});

/* ---------- обновления ---------- */
const REPO='milokwela/MKLauncher',BR='main';
const vcmp=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0)?1:-1}return 0};
ipcMain.handle('ver',()=>app.getVersion());
async function remotePkg(){
  const t=Date.now(),tries=[[`https://raw.githubusercontent.com/${REPO}/${BR}/package.json?t=${t}`,{}],[`https://api.github.com/repos/${REPO}/contents/package.json?ref=${BR}`,{Accept:'application/vnd.github.raw+json'}]];
  let err;
  for(const [u,h] of tries){try{const r=await nf(u,15000,h);if(r.status===404){err=new Error('на GitHub не найден package.json (репозиторий не опубликован или закрыт)');continue}if(!r.ok)throw new Error('GitHub ответил '+r.status);return JSON.parse(await r.text())}catch(e){err=e}}
  throw err;}
let pre=null,preP=null,playing=0,UPD=null;const autoTried={};
function prefetch(v){if(pre&&pre.v===v&&fs.existsSync(pre.z))return preP;if(preP&&preP.v===v)return preP;
  const z=path.join(ROOT,'tmp','upd_pre.zip');pre=null;const pr=(async()=>{try{await dl(`https://codeload.github.com/${REPO}/zip/refs/heads/${BR}`,z);pre={z,v}}catch{}preP=null})();pr.v=v;preP=pr;return pr}
async function updCheck(){const p=await remotePkg();try{fs.writeFileSync(path.join(ROOT,'lastcheck.json'),String(Date.now()))}catch{}if(!p.version)throw new Error('в package.json на GitHub нет поля version');const r={cur:app.getVersion(),last:p.version,log:String(p.changelog||'').slice(0,160),new:vcmp(p.version,app.getVersion())>0};if(r.new){UPD={last:r.last,log:r.log};prefetch(r.last)}return r}
ipcMain.handle('upd:check',updCheck);
let notified='';
async function applyUpdate(){
  const U=UPD||{};send('upd:state',{stage:'start',to:U.last||'',cur:app.getVersion(),log:U.log||''});await sleep(800);
  const tmp=path.join(ROOT,'tmp','upd');fs.rmSync(tmp,{recursive:true,force:true});fs.mkdirSync(tmp,{recursive:true});
  let z=path.join(tmp,'u.zip');
  try{if(preP)await preP;
    if(pre&&fs.existsSync(pre.z))z=pre.z;else await dl(`https://codeload.github.com/${REPO}/zip/refs/heads/${BR}`,z,300000,'Скачиваю обновление');
    task('Распаковываю обновление…',null);const ex=path.join(tmp,'x');await unzip(z,ex);
    const src=path.join(ex,fs.readdirSync(ex).find(n=>fs.statSync(path.join(ex,n)).isDirectory()));
    const pj=f=>{try{return JSON.stringify(JSON.parse(fs.readFileSync(f)).dependencies)}catch{return ''}};
    const before=pj(path.join(__dirname,'package.json')),cur=app.getVersion();
    try{const bk=path.join(ROOT,'backup');fs.rmSync(bk,{recursive:true,force:true});fs.mkdirSync(bk,{recursive:true});for(const f of ['main.js','index.html','preload.js','package.json'])fs.copyFileSync(path.join(__dirname,f),path.join(bk,f))}catch{}
    fs.cpSync(src,__dirname,{recursive:true,force:true,filter:s=>!/[\\/](node|node_modules|\.git)([\\/]|$)/.test(s.slice(src.length))});
    if(before!==pj(path.join(__dirname,'package.json'))){task('Обновляю компоненты…',null);const nd=path.join(__dirname,'node');
      try{await run('cmd',['/c','npm install --no-audit --no-fund'],{cwd:__dirname,env:{...process.env,PATH:nd+';'+process.env.PATH}})}catch{}}
    let to='?';try{to=JSON.parse(fs.readFileSync(path.join(__dirname,'package.json'))).version}catch{}
    try{fs.writeFileSync(path.join(ROOT,'updated.json'),JSON.stringify({from:cur,to}))}catch{}
    try{fs.writeFileSync(path.join(ROOT,'lastupd.json'),JSON.stringify({at:Date.now(),from:cur,to}))}catch{}
  }catch(e){taskEnd();send('upd:state',{stage:'error'});throw e}
  send('upd:state',{stage:'restart'});await sleep(1600);
  app.relaunch();app.exit(0);}
ipcMain.handle('upd:run',()=>applyUpdate());
ipcMain.handle('upd:done',()=>{const f=path.join(ROOT,'updated.json');try{const j=JSON.parse(fs.readFileSync(f,'utf8'));fs.unlinkSync(f);return j}catch{return null}});
async function bgCheck(){try{const u=await updCheck();if(!u.new)return;send('upd:new',u);
  if(load().autoUpd===true&&!playing&&!autoTried[u.last]){autoTried[u.last]=1;send('info','Обновляюсь до версии '+u.last+'…');
    try{await applyUpdate();return}catch(e){send('note','Автообновление не удалось: '+e.message)}}
  if(notified!==u.last){notified=u.last;
    if(Notification.isSupported()){const n=new Notification({title:'MKLauncher — вышло обновление',body:`Версия ${u.last} (у тебя ${u.cur}).${u.log?' '+u.log:''} Нажми, чтобы открыть лаунчер.`,icon:path.join(__dirname,'assets','icon.ico')});
      n.on('click',()=>{if(win){win.show();win.restore();win.focus()}});n.show()}
    if(win&&!win.isFocused())win.flashFrame(true)}}catch{}}

/* ---------- скины ---------- */
const SKD=path.join(ROOT,'skins'),skinFile=id=>path.join(SKD,path.basename(String(id))+'.png'),newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const chk64=buf=>{const [w,h]=pngDims(buf);if(w!==64||h!==64)throw new Error(w===64&&h===32?'это старый формат 64×32 — найди скин 64×64':`нужен скин 64×64 (у тебя ${w}×${h})`)};
function legacyTo64(src){const out=Buffer.alloc(64*64*4);src.copy(out,0,0,64*32*4);
  const cp=(x,y,xo,yo,w,h)=>{for(let j=0;j<h;j++)for(let i=0;i<w;i++){const a=((y+j)*64+x+i)*4,d=((y+j+yo)*64+x+xo+(w-1-i))*4;src.copy(out,d,a,a+4)}};
  [[4,16,16,32,4,4],[8,16,16,32,4,4],[0,20,24,32,4,12],[4,20,16,32,4,12],[8,20,8,32,4,12],[12,20,16,32,4,12],[44,16,-8,32,4,4],[48,16,-8,32,4,4],[40,20,0,32,4,12],[44,20,-8,32,4,12],[48,20,-16,32,4,12],[52,20,-8,32,4,12]].forEach(a=>cp(...a));
  return out}
function toSkin64(buf){const [w,h]=pngDims(buf);if(w===64&&h===64)return buf;
  if(w===64&&h===32){const bm=nativeImage.createFromBuffer(buf).toBitmap();if(bm.length!==64*32*4)throw new Error('не удалось прочитать старый скин');return nativeImage.createFromBitmap(legacyTo64(bm),{width:64,height:64}).toPNG()}
  throw new Error(`нужен скин 64×64 (у тебя ${w}×${h})`)}
function skinAdd(buf,name,model){buf=toSkin64(buf);
  const id=newId();fs.mkdirSync(SKD,{recursive:true});fs.writeFileSync(skinFile(id),buf);return {id,name:String(name).slice(0,24),model:model==='slim'?'slim':'classic'}}
async function uploadMs(buf,variant){
  if(!auth||!auth.access_token)throw new Error('нет доступа к аккаунту Microsoft — войди заново');
  const bd='----MK'+Date.now().toString(16),CR='\r\n';
  const body=Buffer.concat([Buffer.from(`--${bd}${CR}Content-Disposition: form-data; name="variant"${CR}${CR}${variant==='slim'?'slim':'classic'}${CR}--${bd}${CR}Content-Disposition: form-data; name="file"; filename="skin.png"${CR}Content-Type: image/png${CR}${CR}`),buf,Buffer.from(`${CR}--${bd}--${CR}`)]);
  const res=await net.fetch('https://api.minecraftservices.com/minecraft/profile/skins',{method:'POST',headers:{...H,Authorization:'Bearer '+auth.access_token,'Content-Type':'multipart/form-data; boundary='+bd},body:new Uint8Array(body),signal:AbortSignal.timeout(30000)}).catch(e=>{throw new Error('нет связи с api.minecraftservices.com ('+(e.cause?.code||e.message)+')')});
  if(!res.ok){let m='';try{m=(await res.json()).errorMessage||''}catch{}throw new Error('Mojang ответил '+res.status+(m?': '+m:''))}}
ipcMain.handle('skin:file',async()=>{
  const r=await dialog.showOpenDialog(win,{title:'Выбери PNG со скином',properties:['openFile'],filters:[{name:'PNG',extensions:['png']}]});
  if(r.canceled)return null;return skinAdd(fs.readFileSync(r.filePaths[0]),path.basename(r.filePaths[0],path.extname(r.filePaths[0])),'classic')});
async function fetchNick(n){
  n=String(n||'').trim();if(!/^\w{3,16}$/.test(n))throw new Error('ник: 3–16 символов, латиница, цифры, _');
  let id=null,name=n,model='classic',buf=null;
  try{const rs=await nf('https://api.mojang.com/users/profiles/minecraft/'+n,10000);if(rs.status===404||rs.status===204)throw new Error('NOPE');if(rs.ok){const j=await rs.json();id=j.id;name=j.name||n}}catch(e){if(e.message==='NOPE')throw new Error('игрока '+n+' не существует')}
  if(id){try{const p=await J('https://sessionserver.mojang.com/session/minecraft/profile/'+id,10000),pr=(p.properties||[]).find(x=>x.name==='textures');
    if(pr){const t=JSON.parse(Buffer.from(pr.value,'base64').toString()).textures.SKIN;if(t&&t.url){const r=await nf(t.url.replace(/^http:/,'https:'),15000);if(r.ok){buf=Buffer.from(await r.arrayBuffer());if(t.metadata&&t.metadata.model==='slim')model='slim'}}}}catch{}}
  if(!buf)for(const u of ['https://minotar.net/skin/'+n,'https://mc-heads.net/skin/'+n]){try{const r=await nf(u,15000);if(r.ok){const b=Buffer.from(await r.arrayBuffer());pngDims(b);buf=b;break}}catch{}}
  if(!buf)throw new Error('не удалось скачать скин — нет связи с серверами скинов');
  return {buf,name,model}}
const BSS={Accept:'application/json','X-Requested-With':'XMLHttpRequest'},HASHRX=/^[0-9a-zA-Z]{16,80}$/;
async function fetchTex(it){let hash=it.hash;
  if(!HASHRX.test(hash||'')){hash=null;const tid=Number(it.tid);if(tid>0){const inf=await J('https://littleskin.cn/skinlib/info/'+tid,15000,BSS);hash=(inf.data||inf).hash}}
  if(!HASHRX.test(hash||''))throw new Error('неизвестный скин');
  const r=await nf('https://littleskin.cn/textures/'+hash,20000);if(!r.ok)throw new Error('LittleSkin ответил '+r.status);
  return {buf:Buffer.from(await r.arrayBuffer()),name:String(it.name||'LittleSkin'),model:it.model==='slim'?'slim':'classic'}}
const fetchItem=it=>it&&it.kind==='tex'?fetchTex(it):fetchNick(it&&it.name);
ipcMain.handle('skin:web',async(_,n)=>{const r=await fetchNick(n);return skinAdd(r.buf,r.name,r.model)});
ipcMain.handle('skin:peek',async(_,it)=>{const r=await fetchItem(it);const b=toSkin64(r.buf);return {data:'data:image/png;base64,'+b.toString('base64'),model:r.model}});
ipcMain.handle('skin:cat-install',async(_,it)=>{const r=await fetchItem(it);return skinAdd(r.buf,r.name,r.model)});
const POPC={
 youtube:['Dream','Technoblade','GeorgeNotFound','Sapnap','Skeppy','BadBoyHalo','TommyInnit','Tubbo_','Ranboo','WilburSoot','CaptainSparklez','Grian','xNestorio','Fruitberries','DanTDM','LDShadowLady','Vikkstar123','Ph1LzA','Quackity','Fundy','Nihachu','Punz','Purpled','ConnorEatsPants','Awesamdude','Eret','EthosLab','Xisuma','Iskall85','Bdoubleo100','GoodTimesWithScar','Docm77','Impulse','TangoTek','Zedaph','Rendog','Keralis','Welsknight','JoeHills','Pearlescentmoon','Smallishbeans','Cubfan135','Stressmonster101','FalseSymmetry','Mumbo_Jumbo','Hermitcraft','Karl_Jacobs','Callahan','Antfrost','Ponk','HBomb94'],
 ru:['Lololoshka','Kuplinov','Vimer','Praetor','Sh4dowT','Zakviel','Dayzer','Frost','Ostap','Ramzes','Sfera','Quantum','Kaidhor','Mazellovvv','Rostik','Zloy','Tilka','Dzhaba','Vertigo','Naughty'],
 legends:['Notch','jeb_','Dinnerbone','Grumm','Searge','slicedlime','Xlson','Kappische','LadyAgnes','TheMogMiner','carnalizer','Tahg','C418','Herobrine','Steve','Alex','Null','Entity303'],
 pvp:['Hypixel','Sk1er','Minikloon','Rezzus','Seitan','Illumina','Technoblade','Mineplex','Mithrandir','Gamerboy80','PrestonPlayz','Aphmau','SSundee','Crainer','Stampy']};
const POPALL=[...new Map(Object.values(POPC).flat().map(n=>[n.toLowerCase(),n])).values()];
async function validNames(){const PCF=path.join(ROOT,'popcache.json');let c={};try{c=JSON.parse(fs.readFileSync(PCF,'utf8'))}catch{}
  if(c.t&&Date.now()-c.t<7*864e5&&c.ok&&Object.keys(c.ok).length)return c.ok;
  const ok={},ch=[];for(let i=0;i<POPALL.length;i+=10)ch.push(POPALL.slice(i,i+10));
  try{await Promise.all(ch.map(async part=>{const r=await net.fetch('https://api.minecraftservices.com/minecraft/profile/lookup/bulk/byname',{method:'POST',headers:{...H,'Content-Type':'application/json'},body:JSON.stringify(part),signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw new Error('bulk '+r.status);for(const p of await r.json())if(p&&p.name)ok[p.name.toLowerCase()]=p.name}))}catch{return null}
  if(!Object.keys(ok).length)return null;try{fs.writeFileSync(PCF,JSON.stringify({t:Date.now(),ok}))}catch{}return ok}
ipcMain.handle('skin:cat',async(_,src,q,page,opt)=>{
  q=String(q||'').trim();page=+page||1;opt=opt||{};
  if(src==='players'){let base=opt.cat&&POPC[opt.cat]?POPC[opt.cat]:POPALL;const ok=await validNames();if(ok)base=base.filter(n=>ok[n.toLowerCase()]).map(n=>ok[n.toLowerCase()]);
    const l=base.filter(n=>n.toLowerCase().includes(q.toLowerCase()));if(/^\w{3,16}$/.test(q)&&!POPALL.some(n=>n.toLowerCase()===q.toLowerCase()))l.unshift(q);
    return {items:l.map(n=>({kind:'nick',name:n,thumb:'https://mc-heads.net/body/'+encodeURIComponent(n)+'/140'})),pages:1,page:1}}
  if(src==='littleskin'){let j;try{j=await J('https://littleskin.cn/skinlib/list?filter=skin&uploader=0&sort='+(opt.sort==='time'?'time':'likes')+'&keyword='+encodeURIComponent(q)+'&page='+page,15000,BSS)}catch(e){throw new Error('LittleSkin не отвечает ('+String(e.message).slice(0,70)+')')}
    const D=j&&j.data,arr=Array.isArray(j)?j:Array.isArray(j.items)?j.items:Array.isArray(D)?D:D&&Array.isArray(D.items)?D.items:D&&Array.isArray(D.data)?D.data:[];
    const pages=(j&&(j.last_page||j.total_pages))||(D&&!Array.isArray(D)&&(D.last_page||D.total_pages))||1;
    const items=arr.filter(x=>x&&x.type!=='cape'&&(x.hash||x.tid)).map(x=>({kind:'tex',tid:x.tid,name:String(x.name||'skin'),hash:x.hash,model:x.type==='alex'?'slim':'classic',thumb:'https://littleskin.cn/preview/'+x.tid+'?height=160',likes:x.likes}));
    return {items,pages,page}}
  throw new Error('неизвестный источник')});
ipcMain.handle('skin:copy',(_,id)=>{clipboard.writeImage(nativeImage.createFromPath(skinFile(id)));return true});
ipcMain.handle('skin:save',async(_,id,name)=>{const r=await dialog.showSaveDialog(win,{title:'Сохранить скин',defaultPath:(String(name||'skin').replace(/[^\w\- а-яА-ЯёЁ]/g,'').trim()||'skin')+'.png',filters:[{name:'PNG',extensions:['png']}]});
  if(r.canceled||!r.filePath)return false;fs.copyFileSync(skinFile(id),r.filePath);return true});
ipcMain.handle('skin:data',(_,ids)=>{const o={};for(const id of ids||[]){try{o[id]='data:image/png;base64,'+fs.readFileSync(skinFile(id)).toString('base64')}catch{}}return o});
ipcMain.handle('skin:rm',(_,id)=>{try{fs.unlinkSync(skinFile(id))}catch{}return true});
ipcMain.handle('skin:apply',async(_,id,model)=>{const f=skinFile(id);try{fs.unlinkSync(FLG)}catch{}if(!fs.existsSync(f))throw new Error('файл скина не найден');
  if(amode==='ms'){await uploadMs(fs.readFileSync(f),model);return 'ms'}
  fs.copyFileSync(f,SKIN);return 'offline'});
ipcMain.handle('skin:get',()=>fs.existsSync(SKIN)?'data:image/png;base64,'+fs.readFileSync(SKIN).toString('base64'):null);

/* ---------- папка новой сборки ---------- */
ipcMain.handle('build:create',(_,n)=>{const base=String(n||'Сборка').replace(/[<>:"/\\|?*]/g,'').trim()||'Сборка';let x=base,i=2;
  while(fs.existsSync(instDir(x)))x=base+' '+i++;
  for(const d of ['mods','resourcepacks','shaderpacks','saves'])fs.mkdirSync(path.join(instDir(x),d),{recursive:true});return x});
/* ---------- даты обновлений ---------- */
ipcMain.handle('upd:last',()=>{const rd=f=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,f),'utf8'))}catch{return null}};
  let checked=null;try{checked=+fs.readFileSync(path.join(ROOT,'lastcheck.json'),'utf8')||null}catch{}
  const u=rd('lastupd.json');return {checked,updated:u}});
/* ---------- консоль ---------- */
const tailF=(f,n)=>{try{return fs.readFileSync(f,'utf8').split(/\r?\n/).filter(Boolean).slice(-n)}catch{return []}};
ipcMain.handle('console:get',()=>({launcher:tailF(LLOG,500),game:tailF(LOG,500)}));
ipcMain.handle('console:dir',()=>shell.openPath(ROOT));
ipcMain.handle('log:write',(_,lvl,msg)=>{llog(String(lvl).slice(0,8),String(msg).slice(0,2000));return true});
/* ---------- прочее ---------- */
ipcMain.handle('app:info',()=>({root:ROOT,version:app.getVersion()}));
ipcMain.handle('app:dir',()=>shell.openPath(ROOT));
ipcMain.handle('log:open',()=>{try{if(!fs.existsSync(LOG))fs.writeFileSync(LOG,'Лог появится после первого запуска игры\n')}catch{}return shell.openPath(LOG)});
ipcMain.handle('app:autostart:get',()=>{try{return !!app.getLoginItemSettings().openAtLogin}catch{return false}});
ipcMain.handle('app:autostart',(_,v)=>{try{app.setLoginItemSettings({openAtLogin:!!v});return true}catch{return false}});
ipcMain.handle('open:url',(_,u)=>{if(typeof u==='string'&&/^https:\/\/github\.com\/milokwela\/MKLauncher\/?$/.test(u))return shell.openExternal(u);return false});

function mkShortcut(){
  const options={target:process.execPath,args:app.isPackaged?'':`"${__dirname}"`,cwd:__dirname,
    icon:path.join(__dirname,'assets','icon-winter.ico'),description:'MKLauncher',
    iconIndex:0,appUserModelId:'com.mkw.mklauncher'};
  const links=[
    path.join(app.getPath('desktop'),'MKLauncher.lnk'),
    path.join(app.getPath('appData'),'Microsoft','Windows','Start Menu','Programs','MKLauncher.lnk')
  ];
  let ok=false;
  for(const file of links){
    try{
      fs.mkdirSync(path.dirname(file),{recursive:true});
      const mode=fs.existsSync(file)?'replace':'create';
      if(shell.writeShortcutLink(file,mode,options))ok=true;
    }catch{}
  }
  return ok;
}
ipcMain.handle('shortcut',()=>mkShortcut());
/* статус в Discord: IPC с повторным подключением и разбором полных кадров */
let rpc=null,rpcId='',rpcOk=false,rpcAct=null,rpcConnecting=false,rpcGeneration=0;
function rpcSend(op,data){if(!rpc||rpc.destroyed)return;const j=Buffer.from(JSON.stringify(data)),h=Buffer.alloc(8);h.writeInt32LE(op,0);h.writeInt32LE(j.length,4);try{rpc.write(Buffer.concat([h,j]))}catch{}}
function rpcPush(){if(rpc&&rpcOk)rpcSend(1,{cmd:'SET_ACTIVITY',args:{pid:process.pid,activity:rpcAct},nonce:String(Date.now())})}
function rpcStop(){rpcGeneration++;const s=rpc;rpc=null;rpcOk=false;rpcConnecting=false;if(s&&!s.destroyed)try{s.destroy()}catch{}}
function rpcOpen(n=0){
  if(rpc||rpcConnecting||!rpcId)return;
  const gen=rpcGeneration,id=rpcId,base=process.platform==='win32'?'\\\\?\\pipe\\':(process.env.XDG_RUNTIME_DIR||process.env.TMPDIR||'/')+'/';
  rpcConnecting=true;
  const attempt=i=>{
    if(gen!==rpcGeneration)return;
    if(i>9){rpcConnecting=false;llog('WARN','Discord IPC не найден. Проверь, что Discord запущен.');return}
    const s=require('net').createConnection(base+'discord-ipc-'+i);
    let buf=Buffer.alloc(0),retrying=false,helloTimer=null;
    const retry=()=>{
      if(retrying||gen!==rpcGeneration)return;
      retrying=true;if(helloTimer)clearTimeout(helloTimer);
      if(rpc===s){rpc=null;rpcOk=false}
      rpcConnecting=false;try{s.destroy()}catch{}
      attempt(i+1);
    };
    s.on('connect',()=>{
      if(gen!==rpcGeneration){s.destroy();return}
      rpc=s;helloTimer=setTimeout(()=>{if(!rpcOk)retry()},6000);
      rpcSend(0,{v:1,client_id:id});
    });
    s.on('data',chunk=>{
      if(rpc!==s||gen!==rpcGeneration)return;
      buf=Buffer.concat([buf,chunk]);
      while(buf.length>=8){
        const op=buf.readInt32LE(0),len=buf.readInt32LE(4);
        if(len<0||len>16*1024*1024){retry();return}
        if(buf.length<8+len)break;
        const payload=buf.subarray(8,8+len);buf=buf.subarray(8+len);
        if(op===1){
          let msg=null;try{msg=JSON.parse(payload.toString('utf8'))}catch{}
          if(msg&&(msg.evt==='READY'||msg.cmd==='READY')){
            rpcOk=true;rpcConnecting=false;if(helloTimer)clearTimeout(helloTimer);
            llog('INFO','Discord Rich Presence подключён');rpcPush();
          }
        }else if(op===2){
          if(!rpcOk){retry();return}
          if(rpc===s){rpc=null;rpcOk=false;rpcConnecting=false}
          try{s.destroy()}catch{}return;
        }else if(op===3){
          try{const h=Buffer.alloc(8);h.writeInt32LE(4,0);h.writeInt32LE(len,4);s.write(Buffer.concat([h,payload]))}catch{}
        }
      }
    });
    s.on('error',e=>{
      if(!rpcOk)retry();
      else if(rpc===s){rpc=null;rpcOk=false;rpcConnecting=false;llog('WARN','Discord IPC: '+String(e.message||e))}
    });
    s.on('close',()=>{
      if(!rpcOk)retry();
      else if(rpc===s){rpc=null;rpcOk=false;rpcConnecting=false;llog('WARN','Discord IPC соединение закрыто')}
    });
  };attempt(n);
}
ipcMain.handle('rpc:set',(_,id,act)=>{
  id=String(id||'');
  if(!/^\d{15,22}$/.test(id)){rpcStop();rpcId='';rpcAct=null;return 'off'}
  if(id!==rpcId){rpcStop();rpcId=id}
  rpcAct=act||null;
  if(!rpc&&!rpcConnecting)rpcOpen(0);
  if(rpcOk)rpcPush();
  return rpcOk?'ok':'connecting';
});
ipcMain.handle('open:dir',(_,n)=>{const d=path.join(ROOT,'instances',path.basename(String(n)));fs.mkdirSync(d,{recursive:true});return shell.openPath(d)});
app.whenReady().then(()=>{
  app.setAppUserModelId('com.mkw.mklauncher');
  const WS=path.join(ROOT,'window.json'),area=require('electron').screen.getPrimaryDisplay().workAreaSize;let ws={};try{ws=JSON.parse(fs.readFileSync(WS,'utf8'))}catch{}
  const ww=Math.min(area.width,ws.width||Math.min(1600,Math.round(area.width*.85))),wh=Math.min(area.height,ws.height||Math.min(940,Math.round(area.height*.88)));
  win=new BrowserWindow({width:ww,height:wh,minWidth:Math.min(1000,area.width),minHeight:Math.min(640,area.height),frame:false,show:false,backgroundColor:'#0d0b14',
    icon:path.join(__dirname,'assets/icon.ico'),webPreferences:{preload:path.join(__dirname,'preload.js'),backgroundThrottling:false}});
  win.setMenu(null);win.once('ready-to-show',()=>{if(ws.max)win.maximize();win.show()});
  win.on('close',()=>{try{const b=win.getNormalBounds();fs.writeFileSync(WS,JSON.stringify({width:b.width,height:b.height,max:win.isMaximized()}))}catch{}});win.loadFile('index.html');
  setTimeout(()=>{const c=load();if(c.shortcut!==3&&mkShortcut()){c.shortcut=3;fs.writeFileSync(CFG,JSON.stringify(c,null,1))}hwInfo()},1500);
  setTimeout(bgCheck,3500);setInterval(bgCheck,20*60*1000);
});
app.on('window-all-closed',()=>app.quit());
