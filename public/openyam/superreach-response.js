(() => {
  async function unpack(p) {
    const bytes=Uint8Array.from(atob(p.data),c=>c.charCodeAt(0));
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const chunks=[];let size=0;const reader=stream.getReader();
    for(;;){const {done,value}=await reader.read();if(done)break;chunks.push(value);size+=value.length;}
    const b=new Uint8Array(size);let at=0;for(const c of chunks){b.set(c,at);at+=c.length;}
    const Type={'<f4':Float32Array,'<u2':Uint16Array,u1:Uint8Array}[p.dtype];
    if(!Type)throw Error('不支持的数据编码');return {values:new Type(b.buffer),shape:p.shape};
  }
  async function init() {
    const f=document.getElementById('sr-response'), api=window.SuperReach;if(!f||!api)return;
    const $=s=>f.querySelector(s), bank=window.SUPERREACH_ROLLOUTS;
    let mode='STEP',mass=2,frame=0,playing=false,last=0,current=null,scene=null;
    const decoded=new Map();
    const names={STEP:'step_595mm',HOME:'home_hold',TRACK:'track'};
    const row=(a,i)=>Array.from(a.values.slice(i*a.shape[1],(i+1)*a.shape[1]));
    const record=()=>bank?.cases.find(c=>c.task===names[mode]&&c.mass_kg===mass);
    function render(){
      current=record();const a=current&&decoded.get(current.id), ready=!!a;
      const seek=$('[data-key="time"]');seek.disabled=!ready;seek.max=String(current?current.sample_ticks.length-1:0);frame=Math.max(0,Math.min(frame,+seek.max));seek.value=String(frame);
      f.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
      f.querySelectorAll('[data-mass]').forEach(b=>{b.setAttribute('aria-pressed',String(+b.dataset.mass===mass));b.disabled=!!bank&&!bank.cases.some(c=>c.task===names[mode]&&c.mass_kg===+b.dataset.mass);});
      f.querySelectorAll('button[data-preset]').forEach(b=>{b.disabled=!ready;});
      $('[data-preset="play"]').textContent=playing?'暂停':'播放';
      if(!ready){$('[data-replay-status]').textContent='该工况暂无可核对逐帧数据；仅显示文稿的仿真汇总，不生成经验轨迹。';api.readings($('[data-response-readings]'),[['工况',`${mode} / ${mass} kg`],['回放','不可用']]);return;}
      const tick=current.sample_ticks[frame], err=a.pos_err_mm.values[frame], peak=a.overshoot_mm?Math.max(...a.overshoot_mm.values):null;
      $('[data-replay-status]').textContent='原生 MuJoCo / CPU · 17k · 6D 位置目标 q_des。显示导出采样帧，不插值；输入目标在区间起点，状态在区间末采样。';
      api.readings($('[data-response-readings]'),[['状态采样时间',`${((tick+1)*bank.dt).toFixed(2)} s · tick ${tick}`],['区间起点 q_des（rad）',row(a.q_des,tick).map(api.fmt).join(' / ')],['当前 TCP 三维误差',`${err.toFixed(2)} mm`],['整段最大方向超调',peak===null?'非 STEP，不定义':`${peak.toFixed(2)} mm`],['末帧误差',`${(current.metrics.position_error_final_m*1000).toFixed(2)} mm`]]);
      const max=Math.max(1,...a.pos_err_mm.values),points=current.sample_ticks.map((t,i)=>`${30+(t+1)/300*350},${205-a.pos_err_mm.values[i]/max*175}`).join(' ');
      $('[data-response-plot]').innerHTML=`<path d="M30 20 V205 H385" fill="none" stroke="currentColor"/><polyline points="${points}" fill="none" stroke="#246ca5" stroke-width="2"/><path d="M${30+(tick+1)/300*350} 20 V205" stroke="#b55a24"/><path d="M${30+75/300*350} 20 V205" stroke="gray" stroke-dasharray="3 4" opacity="${mode==='STEP'?1:0}"/><text x="32" y="15">TCP 误差 · ${max.toFixed(0)} mm</text><text x="30" y="230">0</text><text x="340" y="230">6 s</text>`;
      if(!scene){const pts=Array.from(a.ee_pos.values),xs=pts.filter((_,i)=>i%3===0),zs=pts.filter((_,i)=>i%3===2),loX=Math.min(...xs)-.05,loZ=Math.min(...zs)-.05,span=Math.max(Math.max(...xs)-loX,Math.max(...zs)-loZ,.1)+.05;const project=(x,z)=>`${30+(x-loX)/span*330},${250-(z-loZ)/span*210}`;$('[data-scene]').innerHTML=`<svg viewBox="0 0 400 280" role="img" aria-label="原生 TCP 的 XZ 平面投影"><polyline points="${xs.map((x,i)=>project(x,zs[i])).join(' ')}" fill="none" stroke="#246ca5"/><circle cx="${project(xs[frame],zs[frame]).split(',')[0]}" cy="${project(xs[frame],zs[frame]).split(',')[1]}" r="6" fill="#b55a24"/><text x="20" y="275">无 3D：原生 TCP / XZ 投影（m，同尺度）</text></svg>`;}
      if(scene)scene.update([...row(a.q,tick),...row(a.finger_qpos,frame)],row(a.ee_target,frame),row(a.ee_pos,frame),a.q_ref?row(a.q_ref,frame):null,a.ee_pos.values);
    }
    function preset(p){if(p!=='play')playing=false;if(!current)return;const a=decoded.get(current.id);if(!a)return;if(p==='final'){mode='STEP';mass=2;current=record();frame=current.sample_ticks.length-1;}else if(p==='peak'){mode='STEP';mass=2;current=record();const data=decoded.get(current.id);frame=data.overshoot_mm.values.indexOf(Math.max(...data.overshoot_mm.values));}else if(p==='next')frame++;else if(p==='previous')frame--;else if(p==='play')playing=!playing;}
    api.register('sr-response',render,preset);
    f.addEventListener('input',e=>{if(e.target.matches('[data-key="time"]')){frame=+e.target.value;playing=false;render();}},true);
    f.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;if(b.dataset.mode){mode=b.dataset.mode;frame=0;playing=false;}if(b.dataset.mass){mass=+b.dataset.mass;frame=0;playing=false;}render();});
    if(!bank)return;
    try{
      if(bank.schema!=='superreach-rollouts/v2'||bank.action.field!=='q_des'||bank.action.dimensions!==6)throw Error('回放 schema 不匹配');
      await Promise.all(bank.cases.map(async c=>{const a={};await Promise.all(Object.entries(c.arrays).map(async([k,p])=>{a[k]=await unpack(p);}));decoded.set(c.id,a);}));
      window.dispatchEvent(new CustomEvent('superreach:assets',{detail:{bank,decoded}}));
      if(window.SUPERREACH_SCENE_DATA&&window.THREE)try{scene=await makeScene($('[data-scene]'),window.SUPERREACH_SCENE_DATA);}catch(e){$('[data-scene]').textContent='3D 不可用；时间曲线与原生读数仍可使用。';}
      render();
      const animate=t=>{if(playing&&!document.hidden&&t-last>=bank.dt*1000*(current.sample_ticks[Math.min(frame+1,current.sample_ticks.length-1)]-current.sample_ticks[frame]||1)){last=t;frame++;if(frame>=current.sample_ticks.length){frame=current.sample_ticks.length-1;playing=false;}render();}requestAnimationFrame(animate);};requestAnimationFrame(animate);
    }catch(e){$('[data-replay-status]').textContent=`原生回放未解码：${e.message}。不生成替代帧。`;}
  }
  async function makeScene(host,data){
    const T=window.THREE;if(data.schema!=='openyam-scene-data/v2')throw Error('场景 schema 不匹配');
    const renderer=new T.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));host.replaceChildren(renderer.domElement);
    renderer.domElement.setAttribute('aria-label','OpenYAM 原生关节姿态；拖动环绕，滚轮缩放');renderer.domElement.setAttribute('role','img');
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(38,1,.01,20);camera.up.set(0,0,1);scene.add(new T.HemisphereLight(0xffffff,0x4d5261,2));const light=new T.DirectionalLight(0xffffff,3);light.position.set(2,-2,4);scene.add(light);
    const grid=new T.GridHelper(2,20,0x777777,0xbababa);grid.rotation.x=Math.PI/2;scene.add(grid);
    const geometries=data.instances.map(i=>i.shape==='cylinder'?new T.CylinderGeometry(i.size[0],i.size[0],i.size[1],24):new T.BoxGeometry(...i.size));
    function pose(o){const m=new T.Matrix4();m.makeRotationFromEuler(new T.Euler(...o.rpy,'ZYX'));m.setPosition(...o.xyz);return m;}
    function model(ghost){const groups={};for(const l of data.links){const g=new T.Group();g.matrixAutoUpdate=false;groups[l.name]=g;(l.parent?groups[l.parent]:scene).add(g);}for(const [index,i] of data.instances.entries()){const m=new T.Mesh(geometries[index],new T.MeshStandardMaterial({color:ghost?0x246ca5:new T.Color(...i.rgba.slice(0,3)),transparent:ghost,opacity:ghost?.15:1,depthWrite:!ghost,roughness:.65}));m.matrixAutoUpdate=false;m.matrix.copy(pose(i.origin));groups[i.link].add(m);}return {groups,update(q){for(const l of data.links){const g=groups[l.name],m=pose(l.origin);if(l.joint!==null){const j=data.joints[l.joint],amount=(q[j.qpos_index]??.055)-j.rest_qpos,axis=new T.Vector3(...j.axis);if(j.type==='hinge'){const a=j.anchor_xyz;m.multiply(new T.Matrix4().makeTranslation(...a));m.multiply(new T.Matrix4().makeRotationAxis(axis,amount));m.multiply(new T.Matrix4().makeTranslation(...a.map(v=>-v)));}else m.multiply(new T.Matrix4().makeTranslation(...j.axis.map(v=>v*amount)));}g.matrix.copy(m);g.matrixWorldNeedsUpdate=true;}}};}
    let traceValues=null,trace=null;
    const actual=model(false),ghost=model(true),target=new T.Mesh(new T.SphereGeometry(.012),new T.MeshBasicMaterial({color:0x246ca5,wireframe:true})),tcp=new T.Mesh(new T.SphereGeometry(.007),new T.MeshBasicMaterial({color:0xb55a24}));scene.add(target,tcp);
    let az=-.8,el=.45,r=1.7,drag=null, fitted=false;const center=new T.Vector3(0,0,.25);function draw(){const w=host.clientWidth,h=Math.max(280,host.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.position.set(center.x+r*Math.cos(el)*Math.cos(az),center.y+r*Math.cos(el)*Math.sin(az),center.z+r*Math.sin(el));camera.lookAt(center);camera.updateProjectionMatrix();renderer.render(scene,camera);}
    const canvas=renderer.domElement;canvas.addEventListener('pointerdown',e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);});canvas.addEventListener('pointermove',e=>{if(!drag)return;az-=(e.clientX-drag[0])*.01;el=Math.max(-.1,Math.min(1.4,el+(e.clientY-drag[1])*.01));drag=[e.clientX,e.clientY];draw();});canvas.addEventListener('pointerup',()=>drag=null);canvas.addEventListener('pointercancel',()=>drag=null);canvas.addEventListener('wheel',e=>{e.preventDefault();r=Math.max(.5,Math.min(4,r+e.deltaY*.002));draw();},{passive:false});new ResizeObserver(draw).observe(host);
    const reset=document.createElement('button');reset.textContent='重置镜头';reset.className='sr-camera-reset';reset.addEventListener('click',()=>{az=-.8;el=.45;fitted=false;fit();draw();});host.append(reset);
    function fit(){scene.updateMatrixWorld(true);const bounds=new T.Box3();for(const l of data.links.filter(l=>!l.parent)){bounds.union(new T.Box3().setFromObject(actual.groups[l.name]));if(ghost.groups[l.name].visible)bounds.union(new T.Box3().setFromObject(ghost.groups[l.name]));}bounds.expandByPoint(target.position);bounds.getCenter(center);grid.position.z=bounds.min.z-.04;if(!fitted){r=Math.max(1.1,bounds.getSize(new T.Vector3()).length()*1.9);fitted=true;}}
    return {update(q,goal,pos,ref,positions){if(traceValues!==positions){if(trace){scene.remove(trace);trace.geometry.dispose();trace.material.dispose();}const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.BufferAttribute(positions,3));trace=new T.Line(geometry,new T.LineBasicMaterial({color:0x555b65}));scene.add(trace);traceValues=positions;}actual.update(q);ghost.groups[data.links[0].name].visible=!!ref;if(ref)ghost.update(ref);target.position.set(...goal);tcp.position.set(...pos);fit();draw();}};
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
