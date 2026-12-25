import test from "node:test";
import assert from "node:assert/strict";
import { WorldCore } from "../lib/world-core.js";
import { handsFor, shapeProblems } from "../lib/hands.js";
import { isCopilot } from "../lib/copilot.js";

const call=(world,name,args)=>{
  const h=handsFor("chat").find(h=>h.name===name);
  assert.deepEqual(shapeProblems(h.input,args),[]);
  return h.run({world},args);
};
const screen=parts=>({hand:"define_screen",args:{name:"Test",frame:"desktop",device:"test",parts}});

test("single preview publishes once, warns about unbound values, and probes without changing state",()=>{
 const w=new WorldCore();let updates=0;w.on(()=>updates++);
 const r=call(w,"show_preview",{steps:[
   {hand:"apply",args:{values:{n:3}}},
   screen([{kind:"text",text:"{n} {unknown}"},{kind:"button",text:"+",intent:"increment"}]),
   {hand:"write_moves",args:{moves:[{intent:"increment",ways:[{name:"up",when:"always",values:{n:"=values.n + 1"}}]}]}}
 ]});
 assert.match(r.content[0].text,/unknown/);
 const press=n=>({intent:"increment",expect:{n}});
 assert.ok(!call(w,"probe_moves",{presses:[press(4),press(5)]}).isError);
 assert.ok(call(w,"probe_moves",{presses:[press(99)]}).isError);
 assert.equal(w.data.values.n,3);assert.equal(updates,1);
});
test("a bad step rolls back a batch and cannot invoke file tools",()=>{
 const w=new WorldCore();
 const first={hand:"apply",args:{values:{n:9}}};
 assert.ok(call(w,"show_preview",{steps:[first,screen([{kind:"metric"}])]}).isError);
 assert.deepEqual(w.data.values,{});
 assert.ok(!handsFor("event").some(h=>h.name==="show_preview"));
 const h=handsFor("shared").find(h=>h.name==="show_preview");
 assert.ok(h.run({world:w},{steps:[{hand:"delegate_start",args:{}}]}).isError);
});
test("the same preview accepts moving bodies, pages and different spatial layouts",()=>{
 for(const [hand,kind,args] of [
   ["set_stage","stage",{stage:{width:500,height:300,bodies:[{shape:"circle",x:45,y:42,r:6}]}}],
   ["write_page","page",{html:"<button data-intent='a'>A</button>"}],
   ...["line","grid","radial"].map(layout=>["set_scene","scene",{scene:{layout,regions:[{name:"A"},{name:"B"}]}}])
 ]){
   const w=new WorldCore();
   const r=call(w,"show_preview",{steps:[{hand,args:{value:"v",...args}},screen([{kind,value:"v"}])]});
   assert.ok(!r.isError,r.content[0].text);assert.ok(w.data.values.v);
 }
});
test("Copilot routing is explicit",()=>{
 for(const m of ["copilot","Microsoft Copilot","Copilot"])assert.ok(isCopilot(m));
 for(const m of ["opus","copilot:gpt-5.4","copilot-local","copilot:","codex:x"])assert.ok(!isCopilot(m));
});

test("moving stage respects circle radii, gravity and the pointer after a frame",async t=>{
 const {JSDOM}=await import("jsdom");
 const {readFileSync}=await import("node:fs");
 const {window:w}=new JSDOM("<body></body>",{runScripts:"outside-only"});
 t.after(()=>w.close());
 let frame;
 w.requestAnimationFrame=f=>{frame=f;return 1};w.cancelAnimationFrame=()=>{};
 w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:()=>()=>{}});
 w.eval(readFileSync("ui/parts.js","utf8"));
 const parts=w.KuronParts({getState:()=>({v:{width:300,height:300,bodies:[
   {shape:"circle",x:50,y:50,ay:300,radius:18},{shape:"rect",x:200,y:120,follow:"pointer-y"}
 ]}})});
 const box=parts.stage({field:"v"},"test",{screen:"test"});
 w.document.body.append(box);
 const sim=[...w.KuronParts.stages][0];
 sim.pointer={x:111,y:86};frame(w.performance.now()+30);
 assert.equal(sim.bodies[0].w,36);assert.ok(sim.bodies[0].y>50);
 assert.equal(sim.bodies[1].y,86);assert.equal(sim.bodies[1].x,200);
 parts.reset();
});

test("all spatial layouts build finite geometry, render a frame and release on removal", async t=>{
 const { JSDOM }=await import("jsdom");
 const { readFileSync }=await import("node:fs");
 const {window:w}=new JSDOM("<body></body>",{runScripts:"outside-only"});
 t.after(()=>w.close());
 w.eval(readFileSync("ui/three.min.js","utf8"));
 w.eval(readFileSync("ui/regions.js","utf8"));
 let draws=0,disposed=0,next;
 w.requestAnimationFrame=fn=>{next=fn;return 1};
 w.THREE.WebGLRenderer=class {
   setSize(){}
   render(scene,camera){
     assert.ok(camera.position.toArray().every(Number.isFinite));
     let surfaces=0;
     scene.traverse(node=>{
       if(node.geometry?.attributes.color){
         surfaces++;
         assert.ok(node.geometry.attributes.position.array.every(Number.isFinite));
       }
     });
     assert.equal(surfaces,2);draws++;
   }
   dispose(){disposed++}
 };
 for(const layout of ["line","grid","radial"]){
   const canvas=w.document.createElement("canvas");
   w.document.body.append(canvas);
   const def={layout,period:20,regions:[{name:"One",trees:4},{name:"Two",trees:0}]};
   await w.KuronRegions(canvas,()=>def);
   canvas.dispatchEvent(new w.KeyboardEvent("keydown",{key:"1"}));
   next(w.performance.now()+1250);
   canvas.remove();next(w.performance.now()+1300);
 }
 assert.equal(draws,6);assert.equal(disposed,3);
});
