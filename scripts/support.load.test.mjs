import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
const require=createRequire(import.meta.url);const WebSocket=require('next/dist/compiled/ws');
const fixture=JSON.parse(await readFile(process.env.SUPPORT_FIXTURE,'utf8'));
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(fixture.backend))throw Error('Load tests require a disposable local fixture');
const actors=Object.entries(fixture.actors).filter(([name])=>name.startsWith('load-')).map(([,actor],i)=>({...actor,ip:`192.0.2.${i+1}`}));
if(actors.length!==100)throw Error('100 distinct synthetic sessions required');
const latencies=[],push=[],codes={},sockets=[];let started=0,completed=0;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function api(actor,path,data){const at=performance.now();const response=await fetch(`${fixture.backend}/api/v1/support/${path}`,{method:data?'POST':'GET',headers:{Cookie:`access_token=${actor.token}`,'X-Forwarded-For':actor.ip,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});const body=await response.text();if(path.endsWith('/messages')&&data){latencies.push(performance.now()-at);codes[response.status]=(codes[response.status]??0)+1;}if(!response.ok)throw Error(`${path}: ${response.status} ${body.slice(0,200)}`);return body?JSON.parse(body):null;}
try{
 for(const a of actors)a.ticket=(await api(a,'tickets',{client_id:crypto.randomUUID(),title:'Synthetic load case',context_path:''})).id;
 for(const a of actors){await new Promise((resolve,reject)=>{const ws=new WebSocket(fixture.backend.replace('http:','ws:')+'/api/v1/support/events',{headers:{Origin:'http://localhost:3457',Cookie:`access_token=${a.token}`,'X-Forwarded-For':a.ip}});sockets.push(ws);const timer=setTimeout(()=>reject(Error('socket startup timeout')),15000);let initialized=false;ws.on('error',reject);ws.on('message',bytes=>{const event=JSON.parse(bytes);if(event.type==='invalidate'){if(!initialized){initialized=true;clearTimeout(timer);resolve();}if(a.sentAt){push.push(performance.now()-a.sentAt);a.sentAt=0;}}});});}
 const begin=performance.now(),work=[];
 for(let n=0;n<600;n++){await sleep(Math.max(0,begin+n*100-performance.now()));const a=actors[n%100];a.sentAt=performance.now();started++;work.push(api(a,`tickets/${a.ticket}/messages`,{client_id:crypto.randomUUID(),body:`Synthetic message ${n}`}).then(()=>completed++));}
 await Promise.all(work);await sleep(5500);
 let durable=0;for(const a of actors){const page=await api(a,`tickets/${a.ticket}/messages`);if(page.messages.length!==6)throw Error('lost/duplicated durable messages');durable+=page.messages.length;}
 const stats=list=>{const s=[...list].sort((a,b)=>a-b);return {count:s.length,p50_ms:Math.round(s[Math.floor(s.length*.5)]??0),p95_ms:Math.round(s[Math.floor(s.length*.95)]??0),p99_ms:Math.round(s[Math.floor(s.length*.99)]??0),max_ms:Math.round(s.at(-1)??0)};};
 const result={passed:completed===600&&durable===600,sessions:100,connected_sockets:sockets.length,rate_per_second:10,duration_seconds:60,started,completed,durable_messages:durable,codes,http:stats(latencies),invalidation_signal:stats(push),scope:'Disposable local database, real authentication/HTTP/WebSocket, trusted synthetic proxy IPs; excludes production nginx, SMTP, browser rendering and VM capacity.'};await mkdir('../outputs/support-mini-app',{recursive:true});await writeFile('../outputs/support-mini-app/load-checks.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{for(const ws of sockets)ws.close();await sleep(300);for(const ws of sockets)ws.terminate();}
