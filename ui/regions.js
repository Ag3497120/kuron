// Procedural radial landscapes. All lengths are metres. One instanced batch per primitive per region.
window.KuronRegions = async function(canvas,getDef,opts={}) {
  const T=window.THREE, V=T.Vector3, tau=Math.PI*2, clamp=T.MathUtils.clamp;
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(48,1,.5,40000);
  const sky=new T.Color(0xa8c9e5);
  scene.background=sky;
  scene.add(new T.HemisphereLight(0xf1faff,0xe2ae89,1.65));
  const sun=new T.DirectionalLight(0xffe6c4,2.15);sun.position.set(-4,6,3);scene.add(sun);
  const geo={box:new T.BoxGeometry(),column:new T.CylinderGeometry(.5,.5,1,14),
    dome:new T.SphereGeometry(.5,16,10),cone:new T.ConeGeometry(.5,1,20),
    spire:new T.ConeGeometry(.5,1,6),pyramid:new T.ConeGeometry(.707,1,4).rotateY(Math.PI/4),
    arch:new T.TorusGeometry(.42,.08,6,30,Math.PI)};
  const solid=new T.MeshStandardMaterial({roughness:.86,flatShading:true});
  const ground=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,side:T.DoubleSide});
  const world=new T.Group();scene.add(world);
  let R,depth,gap,groups,def,signature,span,radial,origin,flight=null,tour=false,free=false,drag,az=.36,el=.69,dist,aim=new V();
  const keys=new Set(), disposables=[], abort=new AbortController();
  const listen=(node,type,fn,options)=>node.addEventListener(type,fn,{...options,signal:abort.signal});
  const num=(x,f,min,max)=>clamp(Number.isFinite(+x)?+x:f,min,max);
  const color=(s,f)=>new T.Color(typeof s==="string"&&/^#[0-9a-f]{6}$/i.test(s)?s:f);
  function clear(){world.clear();for(const obj of disposables)obj.dispose();disposables.length=0}
  function build(d){
    clear();def=d;signature=JSON.stringify(d);groups=[];flight=null;tour=false;origin=performance.now();
    R=num(d.radius,500,5,5000);depth=num(d.depth,R*.23,1,2000);gap=num(d.gap,R*.02,0,d.layout==="radial"?R*.08:R*2);
    radial=d.layout==="radial";
    const cols=d.layout==="line"?d.regions.length:Math.ceil(Math.sqrt(d.regions.length));
    const rows=Math.ceil(d.regions.length/cols);
    span=radial?R:Math.max(cols,rows)*(R+gap)*.56;
    camera.near=Math.min(.5,R/600);camera.far=Math.max(40000,span*10);camera.updateProjectionMatrix();dist=span*2.8;aim.set(0,-depth*.18,0);scene.fog=new T.FogExp2(0xcde2eb,.12/span);
    let seed=(Number(d.seed)||7)>>>0;
    const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
    const regions=d.regions.slice(0,24), half=Math.PI/regions.length;
    const core=new T.Mesh(geo.column,new T.MeshBasicMaterial({color:0xffad42}));
    core.scale.set(R*.061,depth,R*.061);core.position.y=-depth*.55;if(radial&&d.core)world.add(core);disposables.push(core.material);
    function batch(parent) {
      const data=new Map(),o=new T.Object3D();
      function add(type,x,y,z,w,h,b,c,yaw=0){
        if(!Object.hasOwn(geo,type))return;
        o.position.set(x,y,z);o.scale.set(w,h,b);o.rotation.set(0,yaw,0);o.updateMatrix();
        if(!data.has(type))data.set(type,[]);
        data.get(type).push([o.matrix.clone(),c]);
      }
      function finish(){
        for(const [type,list] of data){
          const m=new T.InstancedMesh(geo[type],solid,list.length);
          list.forEach(([a,c],i)=>{m.setMatrixAt(i,a);m.setColorAt(i,c)});
          parent.add(m);disposables.push(m);
        }
      }
      return {add,finish};
    }
    const clouds=batch(world);
    for(let i=0;i<(d.clouds?240:0);i++){
      const a=rand()*tau,r=span*(.4+rand()*5),size=span*(.35+rand()*.62);
      clouds.add("dome",r*Math.cos(a),-depth-span*(.52+rand()*.3),r*Math.sin(a),size*1.8,size*.38,size,new T.Color(0xf8fafc));
    }
    clouds.finish();
    regions.forEach((reg,i)=>{
      const g=new T.Group(),a=radial?Math.PI-(i+.5)*2*half:0;
      if(!radial)g.position.set((i%cols-(cols-1)/2)*(R+gap),0,(Math.floor(i/cols)-(rows-1)/2)*(R+gap)-R*.5);
      g.rotation.y=a;world.add(g);
      const {add,finish}=batch(g);
      const land=color(reg.land,0x7da457),rock=color(reg.rock,0xa47155),water=color(reg.water,0x289fae);
      const H=num(reg.height,R*.088,0,R),focus=R*(radial ? .76:.5),phase=rand()*tau;
      const channel=z=>Math.sin(z/R*11+phase)*.075+.22;
      function height(x,z){
        if(!radial)return H*(1-.12*Math.pow(Math.max(Math.abs(2*x/R),Math.abs(2*z/R-1)),6));
        const v=z/R,u=x/R,ridge=Math.exp(-((v-.51)**2)*30);
        const rough=Math.sin(31*u+phase)*Math.cos(21*v)+.38*Math.sin(86*u+32*v)+.14*Math.cos(236*v-54*u);
        return H*(.03+ridge*(.63+.24*rough)+.055*rough)*clamp((Math.hypot(x,z-focus)-R*.11)/(R*.11),0,1);
      }
      const pts=[],colors=[];
      function tri(p,q,r,c){pts.push(...p,...q,...r);for(let k=0;k<3;k++)colors.push(c.r,c.g,c.b)}
      function quad(p,q,r,s,c){tri(p,q,r,c);tri(r,s,p,c)}
      const N=88,M=56;
      const at=(j,k)=>{
        const r=R*(.034+.966*j/N),t=(2*k/M-1)*half;
        const z0=radial?Math.cos(t)*r:R*j/N;
        const u=k/M*2-1, bent=u+channel(z0)*(1-Math.abs(u));
        const x=radial?Math.sin(bent*half)*r:bent*R*.5,z=radial?Math.cos(bent*half)*r:z0;
        return [x,height(x,z),z];
      };
      const edge=(p,q)=>{
        let top=p,next=q;
        for(let k=1;k<=7;k++){
          const scale=1-Math.max(0,k-4)*.033;
          const low=([x,y,z])=>[x*scale,-depth*(k/7+.022*Math.sin(x*.018+z*.024+k)),z*scale];
          const b=low(p),c=low(q);
          quad(top,next,c,b,rock.clone().multiplyScalar([0,.53,.84,.63,1,.74,.47,.28][k]*(.84+.23*rand())));
          top=b;next=c;
        }
        tri(top,next,[0,-depth,focus*.7],rock.clone().multiplyScalar(.3));
      };
      for(let j=0;j<N;j++)for(let k=0;k<M;k++){
        const p=at(j,k),q=at(j+1,k),r=at(j+1,k+1),s=at(j,k+1);
        const river=reg.water&&Math.abs((k+.5)/M-.5)<.018;
        const shade=river?water:land.clone().lerp(rock,clamp(p[1]/(H||1),0,1)*.7);
        quad(p,q,r,s,shade.clone().multiplyScalar(.87+.17*rand()));
        if(!j)edge(p,s);if(j===N-1)edge(q,r);if(!k)edge(p,q);if(k===M-1)edge(r,s);
      }
      const terrain=new T.BufferGeometry();
      terrain.setAttribute("position",new T.Float32BufferAttribute(pts,3));
      terrain.setAttribute("color",new T.Float32BufferAttribute(colors,3));
      terrain.computeVertexNormals();g.add(new T.Mesh(terrain,ground));disposables.push(terrain);
      const bark=new T.Color(0x65482e),leaf=color(reg.leaf,0x386f39);
      for(let k=0;k<num(reg.trees,700,0,3000);k++){
        const radius=R*(.2+.79*rand()),t=(rand()*1.94-.97)*half,x=radial?radius*Math.sin(t):R*(rand()-.5),z=radial?radius*Math.cos(t):R*rand();
        if(reg.water&&Math.abs((radial?t/half:2*x/R)-channel(z))<.075||Math.hypot(x,z-focus)<.15*R||Math.hypot(x+.17*R,z-.69*R)<.13*R)continue;
        const y=height(x,z),h=Math.min(6+rand()*22,R*(.08+.19*rand()));
        add("box",x,y+h*.21,z,h*.1,h*.65,h*.1,bark);
        add(reg.flatTrees?"dome":"spire",x,y+.66*h,z,h*.8,h*(reg.flatTrees ? .36:1),h*.8,leaf.clone().multiplyScalar(.6+rand()*.85));
      }
      const count=num(reg.houses,120,0,600),side=Math.ceil(Math.sqrt(count)),step=Math.min(25,R*.21/side);
      for(let j=0;j<count;j++){
        const x=-R*.17+(j%side-side/2)*step,z=R*.69+(Math.floor(j/side)-side/2)*step;
        if(radial&&Math.abs(Math.atan2(x,z))>half*.94)continue;
        const y=height(x,z),h=Math.min(R*.12,5+rand()*num(reg.skyline,10,0,130)),w=step*.7,roof=Math.min(4,w*.45);
        add("box",x,y+h/2-3,z,w,h+6,w,new T.Color(0xefe1c4).multiplyScalar(.55+.5*rand()));
        add("pyramid",x,y+h+roof/2,z,w*1.1,roof,w*1.1,color(reg.roof,0x955746));
      }
      for(const p of (reg.parts||[]).slice(0,120)){
        const n=k=>num(p[k],0,-R,R),w=num(p.w,20,.1,R),h=num(p.h,20,.1,R),z=focus+n("z");
        add(p.type,n("x"),n("y")+(p.type==="arch"?0:h/2),z,w,h,num(p.d,w,.1,R),color(p.color,0xeee5ce),n("turn")*Math.PI/180);
      }
      finish();groups.push({g,a,focus,name:reg.name,y:height(0,focus)});
    });
  }
  build(getDef());
  const box=canvas.parentElement;
  const label=document.createElement("div");
  label.style.cssText="position:absolute;top:10px;left:10px;background:#09223bcc;color:white;padding:6px 10px;border-radius:6px;font:12px system-ui;pointer-events:none";
  box.append(label);
  canvas.tabIndex=0;
  function visit(index){
    const group=groups[index],p=group?group.g.localToWorld(new V(0,group.y+R*.027,group.focus)):new V(0,radial?-depth*.18:groups.reduce((n,g)=>n+g.y,0)/groups.length-depth*.25,0);
    flight={start:performance.now(),from:aim.clone(),to:p,d0:dist,d1:group?R*(radial ? .32:1.3):index===-2?R*.3:span*2.8,a0:az,a1:group?group.a+.45:.36,e0:el,e1:group ? .37:.69};
    label.textContent=group?.name||"0 全景 · 数字で移動 · T 自動飛行";free=false;
  }
  visit(-1);
  const stop=()=>{tour=false;flight=null};
  listen(canvas,"pointerdown",e=>{canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];stop()});
  listen(canvas,"contextmenu",e=>e.preventDefault());
  listen(canvas,"lostpointercapture",()=>drag=null);
  listen(canvas,"pointermove",e=>{
    if(!drag)return;
    const x=e.clientX-drag[0],y=e.clientY-drag[1];drag=[e.clientX,e.clientY];
    if(e.shiftKey||e.buttons===2){aim.x+=(-x*Math.cos(az)-y*Math.sin(az))*dist*.002;aim.z+=(x*Math.sin(az)-y*Math.cos(az))*dist*.002}
    else{az-=x*.006;el=clamp(el+y*.006,-.15,1.51)}
  });
  listen(canvas,"wheel",e=>{stop();e.preventDefault();dist=clamp(dist*Math.exp(e.deltaY*.001),3,span*6)},{passive:false});
  listen(canvas,"keydown",e=>{
    const k=e.key.toLowerCase();if(e.repeat)return;stop();keys.add(k);
    if(/^\d$/.test(k))visit(+k-1);
    if(k==="c")visit(-2);
    if(k==="f")free=!free;
    if(k==="t"){tour=true;visit(0)}
  });
  listen(canvas,"keyup",e=>keys.delete(e.key.toLowerCase()));
  listen(canvas,"blur",()=>keys.clear());
  let last=origin,next=origin;
  function frame(now){
    if(!canvas.isConnected){abort.abort();clear();for(const x of [...Object.values(geo),solid,ground,renderer])x.dispose();label.remove();return}
    const dt=Math.min(.08,(now-last)*.001);last=now;
    if(now>next){next=now+350;if(getDef()!==def&&getDef()?.regions){def=getDef();if(signature!==JSON.stringify(def))build(def)}}
    const t=(now-origin)*.001;
    const offset=groups.length>1?gap*(1+(def.period>0 ? .39*Math.sin(t*tau/def.period):0))/(2*Math.sin(Math.PI/groups.length)):0;
    if(radial)groups.forEach(({g,a})=>g.position.set(Math.sin(a)*offset,0,Math.cos(a)*offset));
    if(flight){
      const f=flight,k=clamp((now-f.start)/3000,0,1),u=k*k*(3-2*k);
      aim.lerpVectors(f.from,f.to,u);dist=f.d0+(f.d1-f.d0)*u;el=f.e0+(f.e1-f.e0)*u;az=f.a0+Math.atan2(Math.sin(f.a1-f.a0),Math.cos(f.a1-f.a0))*u;
      if(tour&&k===1&&now-f.start>5000)visit((groups.findIndex(g=>g.name===label.textContent)+1)%groups.length);
      else if(!tour&&k===1)flight=null;
    }
    const axis=(x,y)=>Number(keys.has(x))-Number(keys.has(y)),speed=dt*Math.max(15,dist*.52)*(keys.has("shift")?4:1);
    const dx=axis("d","a")*speed,dz=axis("s","w")*speed;
    aim.x+=dx*Math.cos(az)+dz*Math.sin(az);aim.z+=dz*Math.cos(az)-dx*Math.sin(az);aim.y+=axis("e","q")*speed;
    if(free)aim.y+=dz*Math.sin(el);
    camera.position.setFromSphericalCoords(dist,Math.PI/2-el,az).add(aim);camera.lookAt(aim);
    const w=Math.max(2,canvas.clientWidth),h=Math.max(2,canvas.clientHeight);
    if(canvas.width!==w||canvas.height!==h){renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
    renderer.render(scene,camera);
    if(window.KuronLive)Object.assign(window.KuronLive.values,{"scene.fps":Math.round(1/dt),"scene.ms":dt*1000});
    requestAnimationFrame(frame);
  }
  queueMicrotask(() => frame(performance.now()));return {scale:1};
};
