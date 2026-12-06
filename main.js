const {app,BrowserWindow,ipcMain,dialog,shell,net,Notification}=require('electron');const os=require('os');
const path=require('path'),fs=require('fs'),{promisify}=require('util');
const run=promisify(require('child_process').execFile);
const {Client,Authenticator}=require('minecraft-launcher-core');
const {Auth}=require('msmc');
const ROOT=path.join(app.getPath('appData'),'.mklauncher'),CFG=path.join(ROOT,'config.json');
fs.mkdirSync(ROOT,{recursive:true});
const def={builds:[],recent:[],java:'java',ram:4096,theme:'night',javaMode:'auto'};
const load=()=>{try{return {...def,...JSON.parse(fs.readFileSync(CFG))}}catch{return {...def}}};
let win,auth=null,amode='';const LOG=path.join(ROOT,'last.log');
const ps=s=>String(s).replace(/'/g,"''");
const send=(c,d)=>win&&win.webContents.send(c,d);
const H={'User-Agent':'MKLauncher/'+app.getVersion()};
const nf=async(u,t,x={})=>{try{return await net.fetch(u,{headers:{...H,...x},signal:AbortSignal.timeout(t)})}catch(e){throw new Error('Нет связи с '+new URL(u).host+' ('+(e.cause?.code||e.message)+'). Проверь интернет или VPN')}};
const FM=async p=>{try{return await J('https://meta.fabricmc.net/v2/'+p)}catch(e){try{return await J('https://bmclapi2.bangbang93.com/fabric-meta/v2/'+p)}catch{throw e}}};
const J=async(u,t=20000)=>{const r=await nf(u,t);if(!r.ok)throw new Error(r.status+' '+u);return r.json()};
const dl=async(u,f,t=300000)=>{const r=await nf(u,t);if(!r.ok)throw new Error('Не скачалось: '+u);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,Buffer.from(await r.arrayBuffer()))};

async function prep(b,java){
  const mc=b.mc;let id,url;
  if(b.loader==='vanilla')return {number:mc,type:'release'};
  if(b.loader==='fabric'){
    const l=(await FM('versions/loader/'+mc))[0]?.loader.version;
    if(!l)throw new Error('Fabric не поддерживает '+mc);
    id=`fabric-loader-${l}-${mc}`;const f=path.join(ROOT,'versions',id,id+'.json');
    if(!fs.existsSync(f)){fs.mkdirSync(path.dirname(f),{recursive:true});
      fs.writeFileSync(f,JSON.stringify(await FM(`versions/loader/${mc}/${l}/profile/json`)));}
    return {number:mc,type:'release',custom:id};
  }
  if(b.loader==='forge'){
    const p=(await J('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos;
    const v=p[mc+'-recommended']||p[mc+'-latest'];if(!v)throw new Error('Forge не найден для '+mc);
    id=`${mc}-forge-${v}`;url=`https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${v}/forge-${mc}-${v}-installer.jar`;
  }else{
    const [,mi,pa='0']=mc.split('.');const pre=`${mi}.${pa}.`;
    const vs=(await J('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge')).versions.filter(x=>x.startsWith(pre));
    const v=vs.filter(x=>!/beta|alpha/.test(x)).pop()||vs.pop();if(!v)throw new Error('NeoForge не найден для '+mc);
    id='neoforge-'+v;url=`https://maven.neoforged.net/releases/net/neoforged/neoforge/${v}/neoforge-${v}-installer.jar`;
  }
  if(!fs.existsSync(path.join(ROOT,'versions',id,id+'.json'))){
    send('prog','Устанавливаю '+b.loader+'… (1–3 мин)');
    const inst=path.join(ROOT,'tmp',id+'.jar');await dl(url,inst);
    const lp=path.join(ROOT,'launcher_profiles.json');if(!fs.existsSync(lp))fs.writeFileSync(lp,'{"profiles":{}}');
    await run(java,['-jar',inst,'--installClient',ROOT],{maxBuffer:1e8});
  }
  return {number:mc,type:'release',custom:id};
}

async function javaFor(mc,c){
  if(c.javaMode==='custom'&&c.java)return c.java;
  const [,mi,pa='0']=mc.split('.');const m=+mi,p=+pa;
  const major=c.javaMode==='auto'?((m>20||(m==20&&p>=5))?21:m>=17?17:8):+(c.javaMode||21);
  const dir=path.join(ROOT,'java',String(major));
  const find=d=>{try{for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory()){const r=find(f);if(r)return r}else if(e.name==='java.exe')return f}}catch{}return null};
  let j=find(dir);
  if(!j){send('prog','Скачиваю Java '+major+'…');const z=path.join(ROOT,'tmp','java.zip');
    try{await dl(`https://api.adoptium.net/v3/binary/latest/${major}/ga/windows/x64/jre/hotspot/normal/eclipse`,z)}catch(e){
      const b=`https://mirrors.tuna.tsinghua.edu.cn/Adoptium/${major}/jre/x64/windows/`;
      const f=[...(await(await nf(b,20000)).text()).matchAll(/href="([^"]+\.zip)"/g)].map(x=>x[1]).pop();if(!f)throw e;await dl(b+f,z)}
    fs.mkdirSync(dir,{recursive:true});
    await run('powershell',['-NoProfile','-Command',`Expand-Archive -Force '${ps(z)}' '${ps(dir)}'`]);
    j=find(dir);if(!j)throw new Error('Java не распаковалась');}
  return j;}
ipcMain.handle('cfg:get',()=>load());
ipcMain.handle('cfg:set',(_,c)=>fs.writeFileSync(CFG,JSON.stringify(c,null,1)));
const FB=['1.21.10','1.21.8','1.21.4','1.21.1','1.20.6','1.20.4','1.20.1','1.19.4','1.18.2','1.17.1','1.16.5','1.12.2','1.8.9'];
ipcMain.handle('mc:versions',async()=>{for(const u of ['https://piston-meta.mojang.com/mc/game/version_manifest_v2.json','https://launchermeta.mojang.com/mc/game/version_manifest_v2.json','https://bmclapi2.bangbang93.com/mc/game/version_manifest_v2.json']){
  try{return {ok:true,list:(await J(u,8000)).versions.filter(v=>v.type==='release').map(v=>v.id)}}catch{}}return {ok:false,list:FB}});
ipcMain.handle('auth:ms',async()=>{const x=await new Auth('select_account').launch('electron');const m=await x.getMinecraft();auth=m.mclc();amode='ms';return {name:m.profile.name,mode:'ms'}});
ipcMain.handle('auth:off',async(_,n)=>{auth=await Promise.resolve(Authenticator.getAuth(n));amode='offline';return {name:n,mode:'offline'}});
ipcMain.handle('java:pick',async()=>{const r=await dialog.showOpenDialog(win,{properties:['openFile']});return r.canceled?null:r.filePaths[0]});
ipcMain.handle('win',(_,a)=>{a==='min'?win.minimize():a==='max'?(win.isMaximized()?win.unmaximize():win.maximize()):win.close()});
ipcMain.handle('mod:search',async(_,q,b)=>{
  const f=[['project_type:mod'],['versions:'+b.mc],['categories:'+b.loader]];
  return (await J('https://api.modrinth.com/v2/search?limit=20&query='+encodeURIComponent(q)+'&facets='+encodeURIComponent(JSON.stringify(f)))).hits;});
const modGet=async(id,b)=>(await J(`https://api.modrinth.com/v2/project/${id}/version?game_versions=${encodeURIComponent(JSON.stringify([b.mc]))}&loaders=${encodeURIComponent(JSON.stringify([b.loader]))}`))[0];
async function modPut(id,b,seen,depth){
  if(seen.has(id))return null;seen.add(id);
  const v=await modGet(id,b);if(!v)return null;
  const f=v.files.find(x=>x.primary)||v.files[0];
  const out=path.join(ROOT,'instances',b.name,'mods',f.filename);
  if(!fs.existsSync(out))await dl(f.url,out);
  const deps=[];
  if(depth<3)for(const d of v.dependencies||[])if(d.dependency_type==='required'&&d.project_id){try{const r=await modPut(d.project_id,b,seen,depth+1);if(r){deps.push(r.file)}}catch{}}
  return {file:f.filename,ver:v.version_number,deps};}
ipcMain.handle('mod:install',async(_,id,b)=>{const r=await modPut(id,b,new Set(),0);if(!r)throw new Error('Нет версии мода для этой сборки');return r});
ipcMain.handle('launch',async(_,b)=>{
  if(!auth)throw new Error('Сначала войдите в аккаунт');if(!b.mc)throw new Error('У сборки нет версии — удали её и создай заново');
  const c=load();send('prog','Подготовка…');
  const jp=await javaFor(b.mc,c);const version=await prep(b,jp);
  const dir=path.join(ROOT,'instances',b.name);fs.mkdirSync(dir,{recursive:true});
  const op=path.join(dir,'options.txt');if(c.rd&&!fs.existsSync(op))fs.writeFileSync(op,`renderDistance:${c.rd}\nmaxFps:${c.fps}\ngraphicsMode:${c.gm}\nfancyGraphics:${c.gm>0}\n`);
  skinPack(dir,b.mc,amode==='offline'&&!!c.skinFile&&fs.existsSync(SKIN));
  const cl=new Client();try{fs.writeFileSync(LOG,'')}catch{}const wl=t=>{try{fs.appendFileSync(LOG,String(t).trim()+'\n')}catch{}};
  const a=(amode==='offline'&&c.skinUuid&&!c.skinFile)?{...auth,uuid:c.skinUuid}:auth;
  cl.on('progress',e=>send('prog',`Загрузка ${e.type}: ${e.task}/${e.total}`));
  cl.on('debug',wl);cl.on('data',d=>{wl(d);send('prog','Игра запущена ✔')});
  cl.on('close',k=>send('prog','Игра закрыта (код '+k+')'+(k?' — лог: '+LOG:'')));
  const p=await cl.launch({authorization:a,root:ROOT,javaPath:jp,version,memory:{max:c.ram+'M',min:'1024M'},customArgs:['-XX:+UseG1GC','-XX:MaxGCPauseMillis=50'],overrides:{gameDirectory:dir}});
  if(!p)throw new Error('Не удалось запустить (проверь путь к Java)');
});
const REPO='milokwela/MKLauncher',BR='main';
const vcmp=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0)?1:-1}return 0};
ipcMain.handle('ver',()=>app.getVersion());
async function remotePkg(){
  const t=Date.now(),tries=[[`https://raw.githubusercontent.com/${REPO}/${BR}/package.json?t=${t}`,{}],[`https://api.github.com/repos/${REPO}/contents/package.json?ref=${BR}`,{Accept:'application/vnd.github.raw+json'}]];
  let err;
  for(const [u,h] of tries){try{const r=await nf(u,15000,h);if(r.status===404){err=new Error('на GitHub не найден package.json (репозиторий не опубликован или закрыт)');continue}if(!r.ok)throw new Error('GitHub ответил '+r.status);return JSON.parse(await r.text())}catch(e){err=e}}
  throw err;}
async function updCheck(){const p=await remotePkg();if(!p.version)throw new Error('в package.json на GitHub нет поля version');return {cur:app.getVersion(),last:p.version,new:vcmp(p.version,app.getVersion())>0}}
ipcMain.handle('upd:check',updCheck);
let notified='';
async function bgCheck(){try{const u=await updCheck();if(!u.new)return;send('upd:new',u);
  if(notified!==u.last){notified=u.last;
    if(Notification.isSupported()){const n=new Notification({title:'MKLauncher — вышло обновление',body:`Версия ${u.last} (у тебя ${u.cur}). Нажми, чтобы открыть лаунчер.`,icon:path.join(__dirname,'assets','icon.ico')});
      n.on('click',()=>{if(win){win.show();win.restore();win.focus()}});n.show()}
    if(win&&!win.isFocused())win.flashFrame(true)}}catch{}}
ipcMain.handle('upd:run',async()=>{
  const tmp=path.join(ROOT,'tmp','upd');fs.rmSync(tmp,{recursive:true,force:true});fs.mkdirSync(tmp,{recursive:true});
  const z=path.join(tmp,'u.zip');send('prog','Скачиваю обновление…');
  await dl(`https://codeload.github.com/${REPO}/zip/refs/heads/${BR}`,z);
  await run('powershell',['-NoProfile','-Command',`Expand-Archive -Force '${ps(z)}' '${ps(tmp)}'`]);
  const src=path.join(tmp,fs.readdirSync(tmp).find(n=>fs.statSync(path.join(tmp,n)).isDirectory()));
  const pj=f=>{try{return JSON.stringify(JSON.parse(fs.readFileSync(f)).dependencies)}catch{return ''}};
  const before=pj(path.join(__dirname,'package.json'));
  fs.cpSync(src,__dirname,{recursive:true,force:true,filter:s=>!/[\\/](node|node_modules|\.git)([\\/]|$)/.test(s.slice(src.length))});
  if(before!==pj(path.join(__dirname,'package.json'))){send('prog','Обновляю компоненты…');const nd=path.join(__dirname,'node');
    await run('cmd',['/c','npm install --no-audit --no-fund'],{cwd:__dirname,env:{...process.env,PATH:nd+';'+process.env.PATH}});}
  app.relaunch();app.exit(0);});
const PNGSIG='89504e470d0a1a0a';
ipcMain.handle('skin:upload',async(_,variant)=>{
  if(amode!=='ms'||!auth||!auth.access_token)throw new Error('загрузка скина работает при входе через Microsoft');
  const r=await dialog.showOpenDialog(win,{title:'Выбери PNG со скином',properties:['openFile'],filters:[{name:'PNG',extensions:['png']}]});
  if(r.canceled)return null;
  const buf=fs.readFileSync(r.filePaths[0]);
  if(buf.length<33||buf.subarray(0,8).toString('hex')!==PNGSIG)throw new Error('это не PNG-файл');
  const w=buf.readUInt32BE(16),h=buf.readUInt32BE(20);
  if(w!==64||(h!==64&&h!==32))throw new Error(`скин должен быть 64×64 (у тебя ${w}×${h})`);
  const bd='----MK'+Date.now().toString(16),CR='\r\n';
  const body=Buffer.concat([Buffer.from(`--${bd}${CR}Content-Disposition: form-data; name="variant"${CR}${CR}${variant==='slim'?'slim':'classic'}${CR}--${bd}${CR}Content-Disposition: form-data; name="file"; filename="skin.png"${CR}Content-Type: image/png${CR}${CR}`),buf,Buffer.from(`${CR}--${bd}--${CR}`)]);
  const res=await net.fetch('https://api.minecraftservices.com/minecraft/profile/skins',{method:'POST',headers:{...H,Authorization:'Bearer '+auth.access_token,'Content-Type':'multipart/form-data; boundary='+bd},body:new Uint8Array(body),signal:AbortSignal.timeout(30000)}).catch(e=>{throw new Error('нет связи с api.minecraftservices.com ('+(e.cause?.code||e.message)+')')});
  if(!res.ok){let m='';try{m=(await res.json()).errorMessage||''}catch{}throw new Error('Mojang ответил '+res.status+(m?': '+m:''))}
  return true;});
ipcMain.handle('skin:nick',async(_,n)=>{
  n=String(n||'').trim();if(!/^\w{3,16}$/.test(n))throw new Error('ник: 3–16 символов, латиница, цифры, _');
  const j=await (async()=>{const rs=await nf('https://api.mojang.com/users/profiles/minecraft/'+n,10000);if(rs.status===404||rs.status===204)return 0;if(!rs.ok)throw new Error(rs.status);return rs.json()})().catch(()=>undefined);
  if(j===0)throw new Error('лицензионного игрока с ником '+n+' не существует');
  if(j&&j.id)return {id:j.id,name:j.name};
  try{const rs=await J('https://playerdb.co/api/player/minecraft/'+n,10000);const p=rs.data.player;return {id:p.raw_id,name:p.username}}catch{throw new Error('не удалось проверить ник — нет связи с Mojang')}});
const SKIN=path.join(ROOT,'skin.png'),SKN=['alex','ari','efe','kai','makena','noor','steve','sunny','zuri'];
const pngDims=b=>{if(b.length<33||b.subarray(0,8).toString('hex')!==PNGSIG)throw new Error('это не PNG-файл');return [b.readUInt32BE(16),b.readUInt32BE(20)]};
const packFmt=mc=>{const [,mi,pa='0']=mc.split('.');const m=+mi,p=+pa;
  if(m<=8)return 1;if(m<=10)return 2;if(m<=12)return 3;if(m<=14)return 4;if(m==15)return 5;if(m==16)return p>=2?6:5;if(m==17)return 7;if(m==18)return 8;
  if(m==19)return p>=4?13:p>=3?12:9;if(m==20)return p>=5?32:p>=3?22:p>=2?18:15;
  if(m==21)return p>=9?69:p>=7?64:p>=6?63:p>=5?55:p>=4?46:p>=2?42:34;return 99};
function skinPack(dir,mc,on){try{
  const pk=path.join(dir,'resourcepacks','MKSkin'),id=(+mc.split('.')[1]<=12)?'MKSkin':'file/MKSkin',op=path.join(dir,'options.txt');
  fs.rmSync(pk,{recursive:true,force:true});
  if(on){const png=fs.readFileSync(SKIN),w=(n,b)=>{const f=path.join(pk,'assets','minecraft','textures','entity',...n.split('/'));fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,b)};
    fs.mkdirSync(pk,{recursive:true});fs.writeFileSync(path.join(pk,'pack.mcmeta'),JSON.stringify({pack:{pack_format:packFmt(mc),description:'MKLauncher skin'}}));
    w('steve.png',png);w('alex.png',png);for(const n of SKN){w('player/wide/'+n+'.png',png);w('player/slim/'+n+'.png',png)}}
  if(!on&&!fs.existsSync(op))return;
  let t=fs.existsSync(op)?fs.readFileSync(op,'utf8'):'';
  for(const key of ['resourcePacks','incompatibleResourcePacks']){
    const re=new RegExp('^'+key+':(.*)$','m'),m=t.match(re);let arr;try{arr=JSON.parse(m?m[1]:'[]')}catch{arr=[]}
    if(!Array.isArray(arr))arr=[];arr=arr.filter(x=>x!==id);if(on)arr.push(id);
    const line=key+':'+JSON.stringify(arr);t=m?t.replace(re,()=>line):(t&&!t.endsWith('\n')?t+'\n':t)+line+'\n'}
  fs.writeFileSync(op,t)}catch{}}
ipcMain.handle('skin:pick',async()=>{
  const r=await dialog.showOpenDialog(win,{title:'Выбери PNG со скином',properties:['openFile'],filters:[{name:'PNG',extensions:['png']}]});
  if(r.canceled)return null;const b=fs.readFileSync(r.filePaths[0]),[w,h]=pngDims(b);
  if(w!==64||h!==64)throw new Error(`нужен скин 64×64 (у тебя ${w}×${h})`);
  fs.writeFileSync(SKIN,b);return true});
ipcMain.handle('skin:get',()=>fs.existsSync(SKIN)?'data:image/png;base64,'+fs.readFileSync(SKIN).toString('base64'):null);
function mkShortcut(){try{return shell.writeShortcutLink(path.join(app.getPath('desktop'),'MKLauncher.lnk'),'create',{target:process.execPath,args:`"${__dirname}"`,cwd:__dirname,icon:path.join(__dirname,'assets','icon.ico'),description:'MKLauncher',iconIndex:0,appUserModelId:'com.mkw.mklauncher'})}catch{return false}}
ipcMain.handle('shortcut',()=>mkShortcut());
ipcMain.handle('open:dir',(_,n)=>{const d=path.join(ROOT,'instances',n);fs.mkdirSync(d,{recursive:true});return shell.openPath(d)});
ipcMain.handle('hw',async()=>{const cp=os.cpus();let gpu=[];
  try{const {stdout}=await run('powershell',['-NoProfile','-Command','(Get-CimInstance Win32_VideoController).Name']);gpu=stdout.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)}catch{}
  return {cpu:(cp[0]?.model||'?').trim(),cores:cp.length,ram:Math.round(os.totalmem()/2**30*10)/10,gpu}});
app.whenReady().then(()=>{
  app.setAppUserModelId('com.mkw.mklauncher');
  {const c=load();if(c.shortcut!==2&&mkShortcut()){c.shortcut=2;fs.writeFileSync(CFG,JSON.stringify(c,null,1))}}
  win=new BrowserWindow({width:1280,height:760,minWidth:1000,minHeight:640,frame:false,backgroundColor:'#0d0b14',
    icon:path.join(__dirname,'assets/icon.ico'),webPreferences:{preload:path.join(__dirname,'preload.js')}});
  win.setMenu(null);win.loadFile('index.html');
  setTimeout(bgCheck,8000);setInterval(bgCheck,30*60*1000);
});
app.on('window-all-closed',()=>app.quit());
