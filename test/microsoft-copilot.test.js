import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";

test("Microsoft Copilot handoff binds replies to a single request and keeps actions local when possible",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"kuron-ms-"));
  process.env.KURON_APP_DIR=join(dir,"app");
  process.env.KURON_DELEGATE_DIR=join(dir,"jobs");
  const {serveApp}=await import("../lib/app/server.js");
  const app=await serveApp({port:0,folder:dir});
  t.after(()=>{app.close();setTimeout(()=>rmSync(dir,{recursive:true,force:true}),400)});
  const api=async(route,body)=>{
    const res=await fetch("http://127.0.0.1:"+app.port+"/api/app/"+route,{method:body?"POST":"GET",headers:{"content-type":"application/json","x-kuron-token":app.token},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(10000)});
    return res.json();
  };
  await api("settings",{cloudModel:"Microsoft Copilot",eventModel:"Microsoft Copilot"});
  await api("send",{text:"Make a counter"});
  const s=await api("state");
  const {id,prompt}=s.copilotTransfer;
  assert.match(prompt,/Make a counter/);
  assert.ok(!prompt.includes(dir));
  const apply=answer=>api("copilot",{id,action:"apply",answer});
  assert.ok((await apply("not JSON")).error);
  assert.ok((await apply(JSON.stringify({steps:[{hand:"apply",args:{values:{bad:1}}},{hand:"delegate_start",args:{}}]}))).error);
  assert.deepEqual((await api("state")).world.data.values,{});
  const steps=[
    {hand:"apply",args:{values:{n:0}}},
    {hand:"define_screen",args:{name:"Main",frame:"desktop",device:"Mac",parts:[{kind:"button",intent:"add",text:"+"}]}},
    {hand:"write_moves",args:{moves:[{intent:"add",ways:[{name:"up",when:"always",values:{n:"=values.n+1"}}]}]}}
  ];
  assert.ok((await apply("```json\n"+JSON.stringify({steps})+"\n```")).ok);
  assert.ok((await apply("{}")).error);
  assert.equal((await api("event",{intent:"add"})).fast.model,"rule");
  const pending=api("event",{intent:"judge"});
  let q;
  for(let i=0;i<20&&!q;i++)q=(await api("state")).copilotTransfer;
  assert.ok(q.event);
  assert.match(q.prompt,/"n":1/);
  assert.ok((await api("copilot",{id:q.id,action:"apply",answer:'{"text":"done","values":{"n":2}}'})).ok);
  assert.equal((await pending).text,"done");
  assert.equal((await api("state")).world.data.values.n,2);
  await api("send",{text:"next"});
  await api("stop",{});
  assert.equal((await api("state")).copilotTransfer,null);
});
