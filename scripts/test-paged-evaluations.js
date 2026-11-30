'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const calls=[];let session='one',reply=async()=>({data:{rows:[],total:0},error:null});
const status={isConnected:true,textContent:'',innerHTML:''},body={innerHTML:''},title={textContent:''},pagination={};
const ctx={window:{getSessionToken:()=>session,SupabaseSync:{_appliedSeq:0},sb:{rpc:async(name,args)=>{calls.push({name,args});return reply(args);}}},
 currentPage:'evaluations',currentParams:{dept:2},_routeVersion:1,Date,Map,Set,Promise,Number,JSON,setTimeout,clearTimeout,
 document:{getElementById:id=>id==='eval-list-status'?status:id==='eval-list-title'?title:pagination,querySelector:()=>body},
 evalRowHTML:r=>'row '+r.id,renderPagination:(node,opts)=>{node.opts=opts;},MiyarRoutes:{commit(){}},Toast:{error(){}},Utils:{escape:String}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync('public/js/evaluation-list.js','utf8'),ctx);
const list=ctx.window.EvaluationList;
(async()=>{
 let release;reply=()=>new Promise(r=>release=r);
 const a=list.load(),b=list.load();assert.equal(calls.length,1);assert.equal(calls[0].args.p_limit,10);assert.equal(calls[0].args.p_department_id,2);
 release({data:{rows:[{id:10}],total:123},error:null});await Promise.all([a,b]);assert.equal(body.innerHTML,'row 10');assert.equal(pagination.opts.total,123);
 await list.load();assert.equal(calls.length,1,'Warm navigation uses the page cache');
 let old;reply=()=>new Promise(r=>old=r);const stale=list.load(true);
 ctx.currentParams={dept:4};reply=async()=>({data:{rows:[{id:40}],total:1},error:null});await list.load();
 old({data:{rows:[{id:99}],total:1},error:null});await stale;assert.equal(body.innerHTML,'row 40','Late department response cannot replace the current page');
 let superseded;reply=()=>new Promise(r=>superseded=r);const raced=list.load(true);
 ctx.window.SupabaseSync._appliedSeq++;reply=async()=>({data:{rows:[{id:41}],total:1},error:null});
 superseded({data:{rows:[{id:40}],total:1},error:null});await raced;
 assert.equal(body.innerHTML,'row 41','A concurrent directory refresh retries instead of leaving a permanent loader');assert.equal(status.textContent,'');
 const before=calls.length;assert.equal((await list.byIds([])).length,0);assert.equal(calls.length,before,'Empty workflow views read no evaluations');
 const many=Array.from({length:1203},(_,id)=>({id}));reply=async args=>({data:{rows:many.slice(args.p_offset,args.p_offset+args.p_limit),total:many.length},error:null});
 assert.equal((await list.allRows({dept:2,q:'name'})).length,1203);assert(calls.at(-1).args.p_offset===1000);
 let count=0;reply=async()=>({data:{rows:many.slice(0,1000),total:count++?1204:1203},error:null});await assert.rejects(list.allRows({}));
 reply=async()=>({error:{message:'network'}});await list.load(true);assert(status.innerHTML.includes('eval-list-retry'),'Failed loads expose a retry');await assert.rejects(list.allRows({}),'Never export a partial failed result');
 reply=async()=>{session='two';return {data:{rows:[{id:1}],total:1},error:null};};await assert.rejects(list.read());
 const sync=fs.readFileSync('public/js/00-supabase-sync.js','utf8');
 assert(sync.includes("case 'evaluations': case 'cg-objections': case 'cg-actions-report':"));
 console.log('PASS: server pagination, department scopes, page cache, request deduplication, stale-response guard, empty workflow reads, complete exports and session changes');
})().catch(e=>{console.error(e);process.exitCode=1;});
