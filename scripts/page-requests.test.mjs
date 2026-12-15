import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load() {
 const window={location:{pathname:'/a'}};
 const exports={};
 vm.runInNewContext(ts.transpileModule(readFileSync('app/lib/pageRequests.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,window,AbortController,Error});
 return {...exports,window};
}

test('navigation aborts old reads but leaves writes and uploads alone',()=>{
 const m=load();
 const read=m.startPageRead();
 const other=m.startPageRead('HEAD');
 assert.equal(m.startPageRead('POST'),null);
 assert.equal(m.startPageRead('PUT'),null);
 assert.equal(m.startPageRead('PATCH'),null);
 assert.equal(m.startPageRead('DELETE'),null);
 m.syncPageRequests('/a');assert.equal(read.signal.aborted,false);
 m.syncPageRequests('/b');
 assert.equal(read.signal.aborted,true);
 assert.ok(read.signal.reason instanceof m.ObsoleteReadError);
 assert.equal(other.signal.aborted,true);
 m.window.location.pathname='/b';
 const next=m.startPageRead();
 read.dispose();other.dispose();
 assert.equal(next.signal.aborted,false);
 next.dispose();m.syncPageRequests('/c');
 assert.equal(next.signal.aborted,false);
});

test('request started before the navigation effect uses the destination path',()=>{
 const m=load(),first=m.startPageRead();
 m.window.location.pathname='/b';
 const next=m.startPageRead();
 assert.equal(first.signal.aborted,true);
 m.syncPageRequests('/b');assert.equal(next.signal.aborted,false);
 next.dispose();
});

test('caller cancellation stays distinct from navigation cancellation',()=>{
 const m=load(),parent=new AbortController();
 const request=m.startPageRead('GET',parent.signal);
 parent.abort();
 assert.equal(request.signal.aborted,true);
 assert.equal(request.signal.reason.name,'AbortError');
 assert.ok(!(request.signal.reason instanceof m.ObsoleteReadError));
 request.dispose();
 const completed=m.startPageRead('GET',new AbortController().signal);
 completed.dispose();m.syncPageRequests('/b');
 assert.equal(completed.signal.aborted,false);
});
