import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createM365} from "../lib/m365.js";
const registration={m365Tenant:"11111111-1111-1111-1111-111111111111",m365Client:"22222222-2222-2222-2222-222222222222"};

test("Microsoft 365 signs in once, isolates conversations, and submits only after sign-in",async()=>{
  const calls=[],updates=[];
  let polls=0;
  const client=createM365({sleep:async()=>{},request:async(url,options)=>{
    calls.push(url);
    if(url.endsWith("/devicecode")){
      assert.match(options.body.get("scope"),/ExternalItem.Read.All/);
      return Response.json({device_code:"private-code",user_code:"visible",interval:1,expires_in:60});
    }
    if(url.endsWith("/token")){
      assert.equal(options.body.get("device_code"),"private-code");
      if(!polls++)return Response.json({error:"authorization_pending"},{status:400});
      return Response.json({access_token:"private-token",expires_in:600});
    }
    assert.equal(options.headers.Authorization,"Bearer private-token");
    if(url.endsWith("/conversations"))return Response.json({id:"abc"});
    assert.equal(url,"https://graph.microsoft.com/beta/copilot/conversations/abc/chat");
    const body=JSON.parse(options.body);
    assert.equal(body.contextualResources.webContext.isWebEnabled,false);
    assert.ok(body.locationHint.timeZone);
    return Response.json({messages:[body.message,{text:"answer"}]});
  }});
  const ask=()=>client.ask(registration,"question",new AbortController().signal,s=>updates.push(s));
  assert.equal(await ask(),"answer");
  assert.equal(await ask(),"answer");
  assert.deepEqual(updates,[{code:"visible"},{sending:true},{sending:true}]);
  assert.equal(calls.filter(x=>x.endsWith("/conversations")).length,2);
  client.forget();
  await ask();
  assert.equal(calls.filter(x=>x.endsWith("/devicecode")).length,2);
});

test("Mac host applies an automatic answer, cancels a late reply and keeps invalid output for review",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"kuron-graph-"));
  process.env.KURON_APP_DIR=join(dir,"app");
  process.env.KURON_DELEGATE_DIR=join(dir,"jobs");
  const {serveApp}=await import("../lib/app/server.js");
  let answer,aborted=false;
  const m365={forget(){},ask:async(config,prompt,signal,notify)=>{
    notify({sending:true});
    signal.addEventListener("abort",()=>aborted=true);
    return answer;
  }};
  const app=await serveApp({port:0,folder:dir,m365});
  t.after(()=>{app.close();setTimeout(()=>rmSync(dir,{recursive:true,force:true}),400)});
  const api=async(route,body)=>{
    const r=await fetch("http://127.0.0.1:"+app.port+"/api/app/"+route,{method:body?"POST":"GET",headers:{"content-type":"application/json","x-kuron-token":app.token},body:body&&JSON.stringify(body)});
    return r.json();
  };
  const roles={cloudModel:"Microsoft 365 Copilot",eventModel:"Microsoft 365 Copilot"};
  assert.ok((await api("settings",roles)).error);
  await api("settings",{...roles,...registration});
  answer=JSON.stringify({steps:[{hand:"define_screen",args:{name:"demo",frame:"desktop",device:"Mac",parts:[{kind:"heading",text:"Hello"}]}}]});
  await api("send",{text:"test"});
  assert.equal((await api("state")).world.data.screens[0].name,"demo");
  answer='{"values":{"sample":10}}';
  await api("event",{intent:"change"});
  assert.equal((await api("state")).world.data.values.sample,10);
  answer="invalid";
  await api("send",{text:"test"});
  assert.equal((await api("state")).copilotTransfer.status.answer,"invalid");
  await api("stop",{});
  let resolve;
  answer=new Promise(r=>resolve=r);
  aborted=false;
  await api("send",{text:"test"});
  await api("stop",{});
  assert.equal(aborted,true);
  resolve('{"text":"late"}');
  const s=await api("state");
  assert.equal(s.copilotTransfer,null);
  assert.notEqual(s.conversation.messages.at(-1).text,"late");
});
