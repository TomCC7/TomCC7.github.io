(() => {
  if (window.SuperReach) return;
  const figures = new Map();
  const $ = (f, s) => f.querySelector(s);
  const val = (f, k) => +$(f, `[data-key="${k}"]`).value;
  const set = (f, k, v) => { $(f, `[data-key="${k}"]`).value = v; };
  const readings = (el, pairs) => { el.replaceChildren(...pairs.map(([term, value]) => { const box = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = term; const out = document.createElement('output'); out.textContent = value; dd.append(out); box.append(dt, dd); return box; })); };
  const fmt = n => n.toFixed(3);
  function register(id, update, preset) {
    const f = document.getElementById(id); if (!f) return;
    figures.set(id, { f, update, preset });
    f.addEventListener('input', update);
    f.addEventListener('click', e => { const b = e.target.closest('button[data-preset]'); if (b && !b.disabled) activate(id, b.dataset.preset); });
    update();
  }
  function activate(id, p) {
    const entry = figures.get(id); if (!entry) return;
    entry.preset(p); entry.update();
    entry.f.querySelectorAll('button[data-preset]').forEach(b => { if (!['next','previous','play'].includes(b.dataset.preset)) b.setAttribute('aria-pressed', String(b.dataset.preset === p)); });
  }
  window.SuperReach = { register, activate, readings, fmt };
  function init() {
    document.querySelectorAll('span.part-ref[data-figure][data-preset]').forEach(s=>{s.setAttribute('role','button');s.setAttribute('tabindex','0');});
    let mode = 'deploy';
    register('sr-loop', () => {
      const f = document.getElementById('sr-loop');
      const labels = mode === 'bptt' ? ['回放状态','Actor → q_des','固定世界模型 × 32','Critic bootstrap','回报梯度 ← BPTT ← Actor'] : mode === 'fit' ? ['真实回放','8 帧','7 个监督转移','拟合世界模型','预测与真实状态比较'] : ['目标 + 最新反馈','Actor → q_des (6D)','位置 PD','10 × 2 ms 物理步进','新反馈 ↺'];
      $(f,'[data-loop-flow]').querySelectorAll('span').forEach((s,i) => { s.textContent = labels[i]; s.classList.toggle('sr-active', mode === 'deploy' && i === Math.min(4, Math.floor((val(f,'substep')-1)/2))); });
      $(f,'[data-loop-output]').textContent = mode === 'bptt' ? '32 个想象转移 × 20 ms = 0.64 s；固定模型权重，梯度穿过模型。无预测轨迹动画。' : mode === 'fit' ? '8 个真实帧只形成 7 个监督转移，不是 8 个。' : `第 ${val(f,'substep')} / 10 子步；已推进 ${val(f,'substep')*2} ms。`;
    }, p => { const f = document.getElementById('sr-loop'); if(p === 'next') set(f,'substep',val(f,'substep')%10+1); else mode=p; });
    let cancel = false, nativeHistory = null;
    window.addEventListener('superreach:assets',event=>{nativeHistory=event.detail;figures.get('sr-history')?.update();});
    register('sr-mit', () => {
      const f=document.getElementById('sr-mit'), j=val(f,'joint'), kp=[50,60,50,25,15,10][j], kd=[3,4,3,2,1,.8][j]*val(f,'damping');
      const peak=[27,27,27,7,7,7][j], u=val(f,'qdes'), q=.2, dq=val(f,'dq'), P=kp*(u-q), D=-kd*dq, tau=P+D;
      readings($(f,'[data-mit-readings]'),[['固定关节角 q','0.200 rad'],['实测速度 dq',`${fmt(dq)} rad/s`],['Kp / Kd',`${kp} N·m/rad / ${kd} N·m·s/rad`],['u = q_des',`${fmt(u)} rad`],['位置力矩 / 阻尼力矩',`${fmt(P)} / ${fmt(D)} N·m`],['请求 τ_req',`${fmt(tau)} N·m`],['峰值饱和后力矩',`${fmt(Math.max(-peak,Math.min(peak,tau)))} N·m（峰值 ±${peak} N·m）`]]);
      $(f,'[data-nullspace]').hidden=!cancel;
      const legacy=$(f,'[data-null-readings]');legacy.hidden=!cancel;
      if(cancel){
        const delta=val(f,'delta'), oldQ=u-kd/kp*delta;
        readings(legacy,[['旧位置头 / 旧速度头',`${fmt(oldQ)} rad / ${fmt(delta)} rad/s`],['旧位置力矩 / 旧速度力矩',`${fmt(kp*(oldQ-q))} / ${fmt(kd*(delta-dq))} N·m`],['旧双头合成位置',`${fmt(oldQ+kd/kp*delta)} rad`],['旧双头请求力矩',`${fmt(kp*(oldQ-q)+kd*(delta-dq))} N·m`]]);
      }
    },p=>{const f=document.getElementById('sr-mit');cancel=p==='cancel';if(p==='peak'){set(f,'qdes',3);set(f,'dq',.3);}else if(p==='position'){set(f,'qdes',.4);set(f,'dq',.3);set(f,'damping',1);}});
    const curves = [x=>4*Math.exp(-x/.1),x=>4*(1-(Math.hypot(x,.002)-.002)/.1),x=>2.5*(1-(Math.hypot(x,.005)-.005)/.1)+.5*Math.exp(-((x/.005)**2))+.5*Math.exp(-((x/.05)**2))];
    register('sr-reward',()=>{
      const f=document.getElementById('sr-reward'), x=val(f,'distance')/1000, e=val(f,'error'), v=val(f,'velocity'), star=1.5*Math.tanh(-2*e/1.5);
      const slopes=[-40*Math.exp(-x/.1),-40*x/Math.hypot(x,.002),-25*x/Math.hypot(x,.005)-x/.005**2*Math.exp(-((x/.005)**2))-x/.05**2*Math.exp(-((x/.05)**2))];
      readings($(f,'[data-slope-readings]'),[['距离',`${val(f,'distance')} mm`],...curves.map((fn,i)=>[['早期指数','Charbonnier 示例','最终位置项'][i],`得分 ${fmt(fn(x))}；斜率 ${fmt(slopes[i])} m⁻¹`])]);
      readings($(f,'[data-phase-readings]'),[['e / v',`${fmt(e)} rad / ${fmt(v)} rad/s`],['dq_star',`${fmt(star)} rad/s`],['r_vel',fmt(-.8*(v-star)**2)],['r_away',fmt(-8*Math.max(0,e*v))],['r_brake',fmt(-1.5*Math.exp(-((e/.1)**2))*v*v)]]);
      $(f,'[data-reward-curve]').innerHTML='<path d="M35 15 V185 H385" fill="none" stroke="currentColor"/>'+curves.map((fn,i)=>`<path d="${Array.from({length:151},(_,k)=>`${k?'L':'M'}${35+k*2.25},${180-fn(k/1000)*35}`).join(' ')}" fill="none" stroke="${['#b55a24','#777','#246ca5'][i]}" stroke-width="2" stroke-dasharray="${['7 4','2 4','none'][i]}"/>`).join('')+`<path d="M${35+x*2250} 15 V185" stroke="#b55a24"/><text x="35" y="208">0</text><text x="290" y="208">距离 150 mm</text>`;
      $(f,'[data-phase]').innerHTML=`<rect x="182" y="15" width="36" height="220" fill="#246ca5" opacity=".12"/><path d="M20 125 H380 M200 15 V235" stroke="currentColor" opacity=".5"/><path d="${Array.from({length:101},(_,i)=>{const z=-1+i/50;return `${i?'L':'M'}${200+z*180},${125-1.5*Math.tanh(-2*z/1.5)*50}`;}).join(' ')}" stroke="#246ca5" fill="none" stroke-dasharray="5 4"/><circle cx="${200+e*180}" cy="${125-v*50}" r="7" fill="#b55a24"/><text x="24" y="30">v（rad/s）</text><text x="260" y="255">e（rad）</text><text x="25" y="228">蓝虚线：dq_star；浅蓝：制动区</text>`;
    },p=>{const f=document.getElementById('sr-reward'), pair={away:[.5,1],approach:[.5,-1],brake:[.05,-1],stopped:[0,0]}[p];if(pair){set(f,'error',pair[0]);set(f,'velocity',pair[1]);}});
    let selectedFrame=15;
    register('sr-history',()=>{
      const f=document.getElementById('sr-history'), n=val(f,'history');
      $(f,'[data-history-grid]').replaceChildren(...Array.from({length:16},(_,i)=>{
        const button=document.createElement('button'),valid=i>=15-n;
        button.className=valid?'sr-valid':'';button.type='button';
        button.textContent=`${i-15}\n${valid?'有效':'填充'}`;
        button.setAttribute('aria-label',`历史列 ${i+1}，${valid?'有效':'无效填充'}`);
        button.setAttribute('aria-pressed',String(i===selectedFrame));
        button.addEventListener('click',()=>{selectedFrame=i;figures.get('sr-history').update();});
        return button;
      }));
      const pairs=[['有效帧',`${n+1} / 16`],['有效历史跨度',`${(n*.02).toFixed(2)} s`],['稳态窗口','0.30 s'],['选中历史列',`${selectedFrame+1} / 16 · valid = ${selectedFrame>=15-n?1:0}`]];
      if(nativeHistory){
        const c=nativeHistory.bank.cases.find(c=>c.id==='step_595mm/2kg'),a=nativeHistory.decoded.get(c.id),k=n-15+selectedFrame;
        const get=(name)=>k<=0?c.initial_frame.slice({q:0,dq:6,q_des:12}[name],{q:6,dq:12,q_des:18}[name]):Array.from(a[name].values.slice((k-1)*6,k*6));
        for(const name of ['q','dq','q_des'])pairs.push([`${name}₆（${name==='dq'?'rad/s':'rad'}）`,get(name).map(fmt).join(' / ')]);
        pairs.push(['该列时间戳',`${k<=0?c.initial_frame[19]:(k*.02).toFixed(2)} s`]);
        const sample=c.sample_ticks.lastIndexOf(n);
        const z=sample<0?null:a.latent10.values.slice(sample*10,(sample+1)*10);
        pairs.push(['编码器估计 · 归一化质量（1）',z?fmt(z[0]):'该拍未导出估计'],
          ['编码器估计 · 归一化质心（3）',z?Array.from(z.slice(1,4),fmt).join(' / '):'—'],
          ['编码器估计 · 归一化惯量（6）',z?Array.from(z.slice(4),fmt).join(' / '):'—']);
        $(f,'[data-history-evidence]').textContent='原生 2 kg STEP 的重置历史；无效填充复制初始帧，valid=0。点击历史列检查 q / dq / 上一拍 q_des。时间仅作图轴，编码器不读取时间戳。10 维数值是当前拍完整窗口的归一化预测，不是所选历史列或外加砝码的真值。';
      }
      readings($(f,'[data-history-readings]'),pairs);
    },p=>set(document.getElementById('sr-history'),'history',p==='reset'?0:15));
  }
  let down=null,drag=false;
  const ref=e=>e.target.closest?.('span.part-ref[data-figure][data-preset]');
  const selected=()=>{const s=window.getSelection();return s&&!s.isCollapsed;};
  document.addEventListener('pointerdown',e=>{down={x:e.clientX,y:e.clientY};drag=false;});
  document.addEventListener('pointermove',e=>{if(down&&Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)drag=true;});
  document.addEventListener('pointercancel',()=>{down=null;drag=true;});
  document.addEventListener('click',e=>{const r=ref(e);if(r&&!drag&&!selected())activate(r.dataset.figure,r.dataset.preset);down=null;});
  document.addEventListener('keydown',e=>{const r=ref(e);if(!r)return;if(e.key===' ')e.preventDefault();if(e.key==='Enter'&&!selected())activate(r.dataset.figure,r.dataset.preset);});
  document.addEventListener('keyup',e=>{const r=ref(e);if(r&&e.key===' '&&!selected()){e.preventDefault();activate(r.dataset.figure,r.dataset.preset);}});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
