import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),WebSocket=require('next/dist/compiled/ws');
const fixture=JSON.parse(await readFile(process.env.SUPPORT_FIXTURE,'utf8'));
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(fixture.backend))throw Error('Requires disposable local backend');
const dir=await mkdtemp(path.join(tmpdir(),'support-relay-'));let container,network;
try{
 const source=await readFile('../deploy/nginx/support-relay.conf','utf8');const config=source.replace('http://backend:8080',fixture.backend.replace('127.0.0.1','host.docker.internal'));await writeFile(path.join(dir,'relay.conf'),config,{mode:0o644});
 network='support-relay-test-'+process.pid;execFileSync('docker',['network','create',network]);
 container=execFileSync('docker',['run','--rm','-d','--network',network,'--user','101:101','--read-only','--cap-drop','ALL','--tmpfs','/tmp:rw,noexec,nosuid,size=32m,mode=1777','-p','127.0.0.1::8081','-v',`${dir}/relay.conf:/etc/nginx/support-relay.conf:ro`,'--entrypoint','nginx','nginx:1.27-alpine','-c','/etc/nginx/support-relay.conf','-g','daemon off;'],{encoding:'utf8'}).trim();
 const port=execFileSync('docker',['port',container,'8081/tcp'],{encoding:'utf8'}).trim().split(':').at(-1),origin=`http://127.0.0.1:${port}`;
 for(let n=0;;n++){try{if((await fetch(origin+'/healthz')).ok)break;}catch{}if(n>30)throw Error('relay startup failed');await new Promise(r=>setTimeout(r,100));}
 for(const route of ['/api/v1/users','/api/v1/support/tickets','/api/demo/w/0/support/tickets']){if((await fetch(origin+route)).status!==404)throw Error('relay exposes ordinary API '+route);}
 const method=await fetch(origin+'/api/v1/support/events',{method:'POST'});if(method.status!==403)throw Error('relay admitted mutating method');
 const dial=(actor,validOrigin)=>new Promise((resolve,reject)=>{const socket=new WebSocket(origin.replace('http:','ws:')+'/api/v1/support/events',{headers:{Origin:validOrigin?'http://localhost:3457':'http://untrusted.invalid',Cookie:`access_token=${actor.token}`,'X-Forwarded-For':'192.0.2.1'}});const timer=setTimeout(()=>{socket.terminate();reject(Error('relay socket timeout'));},10000);socket.on('message',raw=>{const event=JSON.parse(raw);if(event.type==='invalidate'){clearTimeout(timer);socket.close();resolve(101);}});socket.on('unexpected-response',(_,response)=>{clearTimeout(timer);socket.terminate();resolve(response.statusCode);});socket.on('error',error=>{if(validOrigin){clearTimeout(timer);reject(error);}});});
 if(await dial(fixture.actors.ta,false)!==403)throw Error('relay bypassed origin guard');if(await dial(fixture.actors.ta,true)!==101)throw Error('relay websocket upgrade failed');
 await mkdir('../outputs/support-mini-app',{recursive:true});await writeFile('../outputs/support-mini-app/proxy-checks.json',JSON.stringify({passed:true,checks:['non-root read-only relay','ordinary API paths denied','mutating methods denied','foreign origin rejected by live backend','authenticated websocket upgrade and durable initial invalidation'],scope:'Local Docker relay against disposable live API; production VM remains separately verified at deployment.'},null,2));console.log('Support relay integration passed.');
}catch(error){if(container)console.error(execFileSync('docker',['logs',container],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));throw error;}finally{if(container)execFileSync('docker',['stop','-t','2',container],{stdio:'ignore'});if(network)execFileSync('docker',['network','rm',network],{stdio:'ignore'});await rm(dir,{recursive:true,force:true});}
