(function(){
'use strict';
/* ================= HELPERS ================= */
const W=960,H=640,TAU=Math.PI*2;
const $=id=>document.getElementById(id);
const rand=(a,b)=>a+Math.random()*(b-a);
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const lerp=(a,b,t)=>a+(b-a)*t;
const dist2=(ax,ay,bx,by)=>{const dx=ax-bx,dy=ay-by;return dx*dx+dy*dy;};
const rm=(arr,i)=>{arr[i]=arr[arr.length-1];arr.pop();}; // O(1) unordered remove

/* ================= AUDIO (all synthesized, royalty-free by construction) ================= */
const Snd=(function(){
  let ctx=null,master,musicBus,sfxBus,noiseBuf;
  let muted=false,vol=0.7,duck=1,timer=null,nextT=0,stepN=0,intense=false,musicOn=false;
  const BPM=112,STEP=60/BPM/4;
  const mtof=m=>440*Math.pow(2,(m-69)/12);
  const ROOT=[45,41,48,43];                                   // Am F C G bass roots
  const TRI=[[57,60,64],[53,57,60],[55,60,64],[55,59,62]];    // chord tones
  const ARP=[0,1,2,1,2,1,0,1];
  const LEAD=[2,-1,-1,1,-1,0,-1,1,2,-1,-1,1,-1,2,-1,-1];
  const last={};
  const ok=(k,gap)=>{const n=performance.now();if(last[k]&&n-last[k]<gap)return false;last[k]=n;return true;};

  function init(){
    if(ctx)return true;
    const AC=window.AudioContext||window.webkitAudioContext; if(!AC)return false;
    try{ctx=new AC();}catch(e){ctx=null;return false;}
    const comp=ctx.createDynamicsCompressor(); comp.threshold.value=-14; comp.ratio.value=6;
    master=ctx.createGain(); musicBus=ctx.createGain(); sfxBus=ctx.createGain();
    musicBus.gain.value=0.5*duck; sfxBus.gain.value=0.9;
    musicBus.connect(comp); sfxBus.connect(comp); comp.connect(master); master.connect(ctx.destination);
    noiseBuf=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const d=noiseBuf.getChannelData(0); for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
    applyVol(); return true;
  }
  function unlock(){ if(ctx&&ctx.state!=='running')ctx.resume(); }
  function applyVol(){ if(ctx)master.gain.setTargetAtTime(muted?0:vol,ctx.currentTime,0.03); }
  function setVolume(v){vol=clamp(v,0,1);applyVol();}
  function toggleMute(){muted=!muted;applyVol();return muted;}
  function setDuck(v){duck=v;if(ctx)musicBus.gain.setTargetAtTime(0.5*v,ctx.currentTime,0.15);}
  function setIntense(b){intense=b;}

  // single enveloped oscillator
  function tone(t,type,f0,f1,dur,v,bus,cut){
    const o=ctx.createOscillator(),g=ctx.createGain(); o.type=type; o.frequency.setValueAtTime(f0,t);
    if(f1)o.frequency.exponentialRampToValueAtTime(Math.max(20,f1),t+dur);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002,v),t+0.006); g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    let n=o; if(cut){const f=ctx.createBiquadFilter();f.type='lowpass';f.frequency.value=cut;o.connect(f);n=f;}
    n.connect(g); g.connect(bus||sfxBus); o.start(t); o.stop(t+dur+0.03);
  }
  // filtered noise burst
  function noise(t,dur,v,ftype,f0,f1,bus){
    const s=ctx.createBufferSource(); s.buffer=noiseBuf; s.loop=true;
    const f=ctx.createBiquadFilter(); f.type=ftype; f.frequency.setValueAtTime(f0,t); if(f1)f.frequency.exponentialRampToValueAtTime(Math.max(20,f1),t+dur);
    const g=ctx.createGain(); g.gain.setValueAtTime(v,t); g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    s.connect(f); f.connect(g); g.connect(bus||sfxBus); s.start(t,Math.random()*1.5); s.stop(t+dur+0.03);
  }
  function pad(t,m,dur){
    for(const det of [-7,7]){
      const o=ctx.createOscillator(),f=ctx.createBiquadFilter(),g=ctx.createGain();
      o.type='sawtooth'; o.frequency.value=mtof(m); o.detune.value=det; f.type='lowpass'; f.frequency.value=intense?1400:900;
      g.gain.setValueAtTime(0.0001,t); g.gain.linearRampToValueAtTime(0.026,t+0.5); g.gain.setValueAtTime(0.026,t+dur-0.6); g.gain.linearRampToValueAtTime(0.0001,t+dur);
      o.connect(f); f.connect(g); g.connect(musicBus); o.start(t); o.stop(t+dur+0.05);
    }
  }
  // one 16th-note step of the synthwave sequencer
  function playStep(n,t){
    const s=n%16,bar=Math.floor(n/16)%4,loop=Math.floor(n/64),tri=TRI[bar];
    if(s%4===0){tone(t,'sine',150,42,0.2,0.9,musicBus);}
    if(s===4||s===12){noise(t,0.16,0.3,'highpass',1500,null,musicBus);tone(t,'triangle',220,120,0.1,0.25,musicBus);}
    if(intense||s%4===2)noise(t,0.04,intense?0.1:0.07,'highpass',7500,null,musicBus);
    if(s%2===0)tone(t,'sawtooth',mtof(ROOT[bar]+(s%8===6?12:0)),null,STEP*1.9,0.2,musicBus,intense?700:420);
    tone(t,'square',mtof(tri[ARP[s%8]]+12),null,STEP*0.85,intense?0.045:0.03,musicBus,2200);
    if(s===0)tri.forEach(m=>pad(t,m,STEP*16));
    if((intense||loop%2===1)&&LEAD[s]>=0)tone(t,'sawtooth',mtof(tri[LEAD[s]]+24),null,STEP*2.2,0.05,musicBus,3200);
  }
  function schedule(){
    if(!ctx)return;
    if(nextT<ctx.currentTime-0.3)nextT=ctx.currentTime+0.05;   // recover after tab throttling
    while(nextT<ctx.currentTime+0.3){playStep(stepN,nextT);nextT+=STEP;stepN++;}
  }
  function startMusic(){ if(!ctx||musicOn)return; musicOn=true; nextT=ctx.currentTime+0.1; stepN=0; timer=setInterval(schedule,40); }

  /* ----- sound effects ----- */
  const T=()=>ctx.currentTime;
  const fx={
    laser(){if(!ctx||!ok('l',55))return;const t=T();tone(t,'sawtooth',1100,260,0.11,0.15,sfxBus,3500);tone(t,'square',1650,400,0.06,0.04);},
    enemyShot(){if(!ctx||!ok('e',50))return;tone(T(),'square',520,180,0.16,0.09,sfxBus,2200);},
    explosion(size){if(!ctx||!ok('x',35))return;const t=T(),d=0.35+size*0.45;noise(t,d,0.45+size*0.15,'lowpass',2400,120);tone(t,'sine',140,38,d,0.6);},
    hit(){if(!ctx)return;const t=T();tone(t,'sawtooth',220,55,0.3,0.35,sfxBus,1400);noise(t,0.25,0.35,'bandpass',900,200);},
    shield(){if(!ctx||!ok('s',80))return;tone(T(),'sine',900,1500,0.12,0.14);},
    powerup(){if(!ctx)return;const t=T();[659,784,988,1319].forEach((f,i)=>{tone(t+i*0.07,'triangle',f,null,0.14,0.18);tone(t+i*0.07,'square',f*2,null,0.08,0.04);});},
    alarm(){ // 4 second siren + low pulses
      if(!ctx)return;const t=T(),o=ctx.createOscillator(),g=ctx.createGain(),f=ctx.createBiquadFilter();
      o.type='sawtooth';f.type='lowpass';f.frequency.value=1800;o.frequency.setValueAtTime(440,t);
      for(let i=0;i<8;i++)o.frequency.linearRampToValueAtTime(i%2?460:900,t+(i+1)*0.5);
      g.gain.setValueAtTime(0.0001,t);g.gain.linearRampToValueAtTime(0.2,t+0.05);g.gain.setValueAtTime(0.2,t+3.8);g.gain.linearRampToValueAtTime(0.0001,t+4);
      o.connect(f);f.connect(g);g.connect(sfxBus);o.start(t);o.stop(t+4.05);
      for(let i=0;i<8;i++)tone(t+i*0.5,'sine',90,50,0.35,0.5);
    },
    bossAttack(){if(!ctx||!ok('b',250))return;const t=T();tone(t,'sawtooth',90,320,0.35,0.26,sfxBus,1200);noise(t,0.4,0.28,'lowpass',3000,200);},
    bossDefeat(){if(!ctx)return;const t=T();for(let i=0;i<8;i++){noise(t+i*0.28,0.5,0.5,'lowpass',2600,120);tone(t+i*0.28,'sine',120,40,0.4,0.5);}
      noise(t+2.4,1.8,0.9,'lowpass',3000,60);tone(t+2.4,'sine',90,25,1.8,1);},
    gameOver(){if(!ctx)return;const t=T();[392,311,261,196].forEach((f,i)=>tone(t+i*0.3,'sawtooth',f,f*0.97,0.6,0.2,sfxBus,1200));tone(t+1.2,'sine',98,60,1.6,0.5);},
    victory(){if(!ctx)return;const t=T();[523,659,784,1047,784,1047,1319].forEach((f,i)=>{tone(t+i*0.15,'square',f,null,0.28,0.1,sfxBus,3000);tone(t+i*0.15,'triangle',f/2,null,0.28,0.2);});
      [523,659,784,1047].forEach(f=>tone(t+1.1,'triangle',f,null,1.6,0.12));},
    click(){if(!ctx)return;tone(T(),'square',800,1200,0.05,0.07);}
  };
  return Object.assign({init,unlock,startMusic,setVolume,toggleMute,setDuck,setIntense,isMuted:()=>muted},fx);
})();

/* ================= SPRITES (pre-rendered once for smooth 60 FPS) ================= */
const SPR={},GL={};
function mkRaw(w,h,sc){const c=document.createElement('canvas');c.width=Math.ceil(w*sc);c.height=Math.ceil(h*sc);return c;}
function mk(w,h,fn,sc){sc=sc||2;const c=mkRaw(w,h,sc),g=c.getContext('2d');g.scale(sc,sc);g.translate(w/2,h/2);fn(g);c.lw=w;c.lh=h;return c;}
function poly(g,p){g.beginPath();g.moveTo(p[0][0],p[0][1]);for(let i=1;i<p.length;i++)g.lineTo(p[i][0],p[i][1]);g.closePath();}
function mirror(half){return half.concat(half.slice().reverse().map(p=>[-p[0],p[1]]));}
function sym(g,fn){fn();g.save();g.scale(-1,1);fn();g.restore();}
function lg(g,x0,y0,x1,y1,stops){const gr=g.createLinearGradient(x0,y0,x1,y1);stops.forEach(s=>gr.addColorStop(s[0],s[1]));return gr;}
function neon(g,pts,fill,stroke,blur,lw){poly(g,pts);g.fillStyle=fill;g.shadowColor=stroke;g.shadowBlur=blur;g.fill();g.lineWidth=lw||1.6;g.strokeStyle=stroke;g.stroke();g.shadowBlur=0;}
function whiteOf(c){const w=mkRaw(c.lw,c.lh,c.width/c.lw),g=w.getContext('2d');g.drawImage(c,0,0);g.globalCompositeOperation='source-in';g.fillStyle='#fff';g.fillRect(0,0,w.width,w.height);w.lw=c.lw;w.lh=c.lh;return w;}
function glow(rgb){const c=mkRaw(64,64,1),g=c.getContext('2d'),gr=g.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,'rgba('+rgb+',1)');gr.addColorStop(.25,'rgba('+rgb+',.55)');gr.addColorStop(1,'rgba('+rgb+',0)');g.fillStyle=gr;g.fillRect(0,0,64,64);return c;}
function orb(core,size){return mk(size,size,g=>{const r=size/2,gr=g.createRadialGradient(0,0,0,0,0,r);
  gr.addColorStop(0,'#fff');gr.addColorStop(.26,'rgb('+core+')');gr.addColorStop(.6,'rgba('+core+',.45)');gr.addColorStop(1,'rgba('+core+',0)');g.fillStyle=gr;g.beginPath();g.arc(0,0,r,0,TAU);g.fill();});}

function drawRing(g,R,back){g.save();g.rotate(-0.35);g.scale(1,0.28);g.lineCap='butt';
  g.lineWidth=R*0.26;g.strokeStyle='rgba(230,200,150,.5)';g.beginPath();g.arc(0,0,R*1.5,back?Math.PI:0,back?TAU:Math.PI);g.stroke();
  g.lineWidth=R*0.08;g.strokeStyle='rgba(255,235,200,.55)';g.beginPath();g.arc(0,0,R*1.78,back?Math.PI:0,back?TAU:Math.PI);g.stroke();g.restore();}
function makePlanet(R,kind){
  const ring=kind==='gas',w=Math.ceil(R*2*(ring?1.9:1)+40),h=Math.ceil(R*2*(ring?1.25:1)+40);
  const pal={gas:['#f6d7a0','#c98a4b','#5b3320'],ice:['#c8f4ff','#3a86d6','#0b1f55'],lava:['#ff9a5a','#b3261e','#2b0508']}[kind];
  return mk(w,h,g=>{
    if(ring)drawRing(g,R,true);
    g.save();g.beginPath();g.arc(0,0,R,0,TAU);g.clip();
    let gr=g.createRadialGradient(-R*.4,-R*.4,R*.1,0,0,R*1.05);gr.addColorStop(0,pal[0]);gr.addColorStop(.55,pal[1]);gr.addColorStop(1,pal[2]);g.fillStyle=gr;g.fillRect(-R,-R,R*2,R*2);
    if(kind==='gas'){for(let i=0;i<14;i++){g.fillStyle='rgba('+(i%2?'120,70,30':'255,230,190')+','+rand(.1,.22)+')';g.fillRect(-R,-R+i*(R*2/14)+rand(-4,4),R*2,rand(R*.06,R*.18));}}
    if(kind==='ice'){g.lineCap='round';for(let i=0;i<10;i++){g.strokeStyle='rgba(255,255,255,.3)';g.lineWidth=rand(2,6);g.beginPath();const a=rand(0,TAU);g.arc(rand(-R,R),rand(-R,R),rand(R*.2,R*.6),a,a+rand(1,2.4));g.stroke();}}
    if(kind==='lava'){g.strokeStyle='rgba(255,170,60,.85)';g.lineWidth=1.5;for(let i=0;i<14;i++){let x=rand(-R,R),y=rand(-R,R);g.beginPath();g.moveTo(x,y);for(let k=0;k<6;k++){x+=rand(-9,9);y+=rand(-9,9);g.lineTo(x,y);}g.stroke();}}
    gr=g.createRadialGradient(-R*.55,-R*.55,R*.2,-R*.1,-R*.1,R*1.25);gr.addColorStop(0,'rgba(0,0,0,0)');gr.addColorStop(.6,'rgba(0,0,10,.25)');gr.addColorStop(1,'rgba(0,0,12,.88)');g.fillStyle=gr;g.fillRect(-R,-R,R*2,R*2);
    g.restore();
    g.save();g.strokeStyle=pal[0];g.globalAlpha=.55;g.shadowColor=pal[1];g.shadowBlur=18;g.lineWidth=2;g.beginPath();g.arc(0,0,R,0,TAU);g.stroke();g.restore();
    if(ring)drawRing(g,R,false);
  },1.5);
}
function makeAsteroid(r){return mk(r*2+24,r*2+24,g=>{
  const pts=[];for(let i=0;i<11;i++){const a=i/11*TAU,rr=r*rand(.78,1.08);pts.push([Math.cos(a)*rr,Math.sin(a)*rr]);}
  poly(g,pts);g.fillStyle=g.createRadialGradient(-r*.3,-r*.3,r*.1,0,0,r*1.1);
  const gr=g.createRadialGradient(-r*.3,-r*.3,r*.1,0,0,r*1.1);gr.addColorStop(0,'#b0a69c');gr.addColorStop(1,'#35302c');g.fillStyle=gr;
  g.shadowColor='#ff9a4d';g.shadowBlur=7;g.fill();g.shadowBlur=0;g.lineWidth=1.4;g.strokeStyle='rgba(255,170,100,.6)';g.stroke();
  for(let i=0;i<3;i++){const cx=rand(-r*.5,r*.5),cy=rand(-r*.5,r*.5),cr=rand(r*.12,r*.25);g.fillStyle='rgba(20,16,14,.5)';g.beginPath();g.arc(cx,cy,cr,0,TAU);g.fill();g.strokeStyle='rgba(255,255,255,.18)';g.lineWidth=1;g.beginPath();g.arc(cx,cy,cr,Math.PI,TAU*.75);g.stroke();}
});}
function makeIcon(col,drawFn){return mk(44,44,g=>{
  g.shadowColor=col;g.shadowBlur=10;g.fillStyle='rgba(6,12,30,.85)';g.strokeStyle=col;g.lineWidth=2;g.beginPath();g.arc(0,0,16,0,TAU);g.fill();g.stroke();g.shadowBlur=0;
  g.fillStyle=col;g.strokeStyle=col;drawFn(g);});}

function buildSprites(){
  // --- player ship (faces up) ---
  SPR.player=mk(124,108,g=>{
    neon(g,mirror([[0,-36],[8,-14],[30,10],[44,28],[30,26],[16,20],[10,30],[0,24]]),lg(g,0,-36,0,30,[[0,'#f2fdff'],[.35,'#5ad7ff'],[1,'#1747a8']]),'#7df9ff',14);
    g.fillStyle='rgba(6,16,52,.8)';poly(g,mirror([[0,-26],[6,-8],[14,14],[0,19]]));g.fill();
    g.strokeStyle='#ff3df2';g.lineWidth=2;g.shadowColor='#ff3df2';g.shadowBlur=6;g.beginPath();g.moveTo(-22,12);g.lineTo(-37,25);g.moveTo(22,12);g.lineTo(37,25);g.stroke();g.shadowBlur=0;
    g.fillStyle='#d9f6ff';g.fillRect(-14,-14,4,22);g.fillRect(10,-14,4,22);g.fillStyle='#ff3df2';g.fillRect(-14,-16,4,3);g.fillRect(10,-16,4,3);
    const cg=g.createRadialGradient(0,-8,1,0,-6,11);cg.addColorStop(0,'#fff');cg.addColorStop(.5,'#52e0ff');cg.addColorStop(1,'#0a4a8a');g.fillStyle=cg;g.beginPath();g.ellipse(0,-6,5.5,11,0,0,TAU);g.fill();
    g.fillStyle='#1b2236';g.fillRect(-10,22,7,7);g.fillRect(3,22,7,7);
  });
  // --- scout (small, fast; faces down) ---
  SPR.scout=mk(88,84,g=>{
    neon(g,mirror([[0,24],[7,8],[22,-6],[26,-16],[12,-10],[8,-18],[0,-14]]),lg(g,0,-18,0,24,[[0,'#5a0f22'],[.6,'#d62b4a'],[1,'#ff9aa8']]),'#ff4d6d',12);
    g.fillStyle='#ffd0d6';g.beginPath();g.ellipse(0,4,3.5,7,0,0,TAU);g.fill();
    g.strokeStyle='rgba(255,255,255,.4)';g.lineWidth=1;g.beginPath();g.moveTo(-14,-8);g.lineTo(-6,6);g.moveTo(14,-8);g.lineTo(6,6);g.stroke();
  });
  // --- gunship (shoots) ---
  SPR.gunner=mk(100,96,g=>{
    neon(g,mirror([[0,30],[14,10],[30,-4],[32,-20],[14,-14],[8,-26],[0,-24]]),lg(g,0,-26,0,30,[[0,'#06352a'],[.55,'#14b87a'],[1,'#a8ffd9']]),'#39ff88',12);
    g.fillStyle='#bfffe0';g.fillRect(-16,12,5,18);g.fillRect(11,12,5,18);g.fillStyle='#fff';g.fillRect(-16,28,5,3);g.fillRect(11,28,5,3);
    g.fillStyle='rgba(2,30,24,.8)';poly(g,mirror([[0,-12],[8,0],[0,12]]));g.fill();
    g.fillStyle='#e8fff4';g.beginPath();g.arc(0,0,3,0,TAU);g.fill();
  });
  // --- heavy cruiser ---
  SPR.heavy=mk(144,132,g=>{
    neon(g,mirror([[0,48],[24,40],[50,14],[54,-14],[38,-40],[16,-48],[0,-46]]),lg(g,0,-48,0,48,[[0,'#4a2308'],[.5,'#c9701c'],[1,'#ffd08a']]),'#ffb347',16,2);
    g.fillStyle='rgba(40,16,4,.75)';poly(g,mirror([[0,-34],[26,-22],[32,6],[16,30],[0,34]]));g.fill();
    g.strokeStyle='rgba(255,210,140,.6)';g.lineWidth=1.2;g.beginPath();g.moveTo(-40,-6);g.lineTo(-20,-6);g.moveTo(40,-6);g.lineTo(20,-6);g.moveTo(0,-34);g.lineTo(0,34);g.stroke();
    g.fillStyle='#2a1204';g.fillRect(-40,20,9,26);g.fillRect(31,20,9,26);g.fillStyle='#ffb347';g.fillRect(-40,44,9,3);g.fillRect(31,44,9,3);
    const cg=g.createRadialGradient(0,0,1,0,0,12);cg.addColorStop(0,'#fff');cg.addColorStop(.5,'#ff7a2a');cg.addColorStop(1,'rgba(255,60,0,0)');g.fillStyle=cg;g.beginPath();g.arc(0,0,12,0,TAU);g.fill();
  });
  // --- advanced "Phantom X" ---
  SPR.adv=mk(116,108,g=>{
    neon(g,mirror([[0,36],[10,16],[34,4],[40,-18],[18,-8],[10,-30],[0,-22]]),lg(g,0,-30,0,36,[[0,'#2a0a55'],[.55,'#8a2be2'],[1,'#e9b3ff']]),'#e07bff',14);
    g.strokeStyle='#ff3df2';g.lineWidth=1.6;g.beginPath();g.moveTo(-34,4);g.lineTo(-10,-4);g.moveTo(34,4);g.lineTo(10,-4);g.stroke();
  });
  SPR.advRing=mk(84,84,g=>{g.strokeStyle='rgba(255,120,255,.75)';g.shadowColor='#ff3df2';g.shadowBlur=8;g.lineWidth=2;g.setLineDash([10,7]);g.beginPath();g.arc(0,0,30,0,TAU);g.stroke();g.setLineDash([]);
    for(let i=0;i<4;i++){const a=i*Math.PI/2;g.fillStyle='#ffd0ff';g.beginPath();g.arc(Math.cos(a)*30,Math.sin(a)*30,3.2,0,TAU);g.fill();}});
  // --- final boss ---
  SPR.boss=mk(336,236,g=>{
    neon(g,mirror([[0,-84],[36,-94],[90,-80],[140,-44],[148,-6],[128,34],[98,56],[72,40],[52,78],[24,98],[0,102]]),lg(g,0,-90,0,100,[[0,'#3a2370'],[.5,'#1d1450'],[1,'#0d0a2c']]),'#ff3df2',18,2);
    sym(g,()=>{neon(g,[[78,-52],[132,-36],[134,-6],[112,26],[84,20]],'#2a1b66','#b46bff',8,1.4);});
    neon(g,mirror([[0,-66],[40,-60],[66,-24],[56,22],[28,60],[0,72]]),lg(g,0,-66,0,72,[[0,'#5a6fc0'],[1,'#1a2155']]),'#27e8ff',10,1.4);
    sym(g,()=>{g.fillStyle='#141a38';g.strokeStyle='#ff3df2';g.lineWidth=1.4;g.fillRect(74,22,16,44);g.strokeRect(74,22,16,44);g.fillStyle='#ffb0f8';g.beginPath();g.arc(82,68,5,0,TAU);g.fill();
      g.fillStyle='#ff3df2';poly(g,[[44,-92],[58,-110],[68,-86]]);g.fill();g.fillStyle='#27e8ff';[[100,-30],[112,-14],[120,2],[108,22]].forEach(p=>{g.beginPath();g.arc(p[0],p[1],2.4,0,TAU);g.fill();});});
    g.fillStyle='#141a38';g.strokeStyle='#ff3df2';g.lineWidth=1.4;g.fillRect(-9,70,18,32);g.strokeRect(-9,70,18,32);
    g.strokeStyle='rgba(39,232,255,.5)';g.lineWidth=1.2;g.beginPath();[[-24,-10,-60,-40],[24,-10,60,-40],[-24,0,-70,10],[24,0,70,10],[-18,20,-40,50],[18,20,40,50]].forEach(l=>{g.moveTo(l[0],l[1]);g.lineTo(l[2],l[3]);});g.stroke();
    g.fillStyle=lg(g,0,-30,0,20,[[0,'#050310'],[1,'#1a0f3a']]);g.strokeStyle='#27e8ff';g.lineWidth=2;g.shadowColor='#27e8ff';g.shadowBlur=10;g.beginPath();g.arc(0,-6,26,0,TAU);g.fill();g.stroke();g.shadowBlur=0;
  });
  ['player','scout','gunner','heavy','adv','boss'].forEach(k=>{SPR[k+'W']=whiteOf(SPR[k]);});
  // --- bullets ---
  SPR.pb=mk(16,44,g=>{g.shadowColor='#27e8ff';g.shadowBlur=10;g.fillStyle='#27e8ff';g.beginPath();g.ellipse(0,0,3.4,15,0,0,TAU);g.fill();g.shadowBlur=0;g.fillStyle='#fff';g.beginPath();g.ellipse(0,0,1.6,12,0,0,TAU);g.fill();});
  SPR.oRed=orb('255,60,80',22);SPR.oAmb=orb('255,170,40',26);SPR.oBig=orb('255,120,30',42);SPR.oPink=orb('255,60,230',24);SPR.oBoss=orb('190,90,255',30);SPR.oHot=orb('255,70,120',32);
  // --- glows ---
  const C={cyan:'39,232,255',orange:'255,150,40',yellow:'255,230,120',red:'255,60,70',pink:'255,60,220',purple:'170,90,255',green:'70,255,150',white:'255,255,255',smoke:'40,40,55'};
  for(const k in C)GL[k]=glow(C[k]);
  // --- pickups ---
  SPR.pk_health=makeIcon('#43ff9a',g=>{g.fillRect(-3.5,-9,7,18);g.fillRect(-9,-3.5,18,7);});
  SPR.pk_shield=makeIcon('#27e8ff',g=>{g.lineWidth=2.2;poly(g,[[0,-10],[9,-6],[8,3],[0,10],[-8,3],[-9,-6]]);g.stroke();});
  SPR.pk_weapon=makeIcon('#ffb340',g=>{poly(g,[[-8,-2],[0,-10],[8,-2],[4,-2],[4,6],[-4,6],[-4,-2]]);g.fill();});
  // --- world ---
  SPR.planets=[makePlanet(70,'gas'),makePlanet(44,'ice'),makePlanet(30,'lava')];
  SPR.ast=[[34,38,41].map(()=>makeAsteroid(34)),[0,1,2].map(()=>makeAsteroid(22)),[0,1,2].map(()=>makeAsteroid(12))];
  // vignette for damage
  const v=mkRaw(W,H,1),vg=v.getContext('2d'),gr=vg.createRadialGradient(W/2,H/2,H*.35,W/2,H/2,H*.85);gr.addColorStop(0,'rgba(255,0,30,0)');gr.addColorStop(1,'rgba(255,0,30,.85)');vg.fillStyle=gr;vg.fillRect(0,0,W,H);SPR.vig=v;
  // nebula tile (wraps vertically)
  const NH=1024,nb=mkRaw(W,NH,1),ng=nb.getContext('2d'),cols=['120,40,200','30,80,220','200,40,170','20,150,200','90,30,160'];
  for(let i=0;i<16;i++){const x=rand(0,W),y=rand(0,NH),r=rand(140,330),c=cols[i%cols.length];
    for(const oy of [-NH,0,NH]){const g2=ng.createRadialGradient(x,y+oy,0,x,y+oy,r);g2.addColorStop(0,'rgba('+c+',.30)');g2.addColorStop(1,'rgba('+c+',0)');ng.fillStyle=g2;ng.fillRect(x-r,y+oy-r,r*2,r*2);}}
  SPR.neb=nb;
}
buildSprites();
function drawSpr(ctx,s,x,y){ctx.drawImage(s,x-s.lw/2,y-s.lh/2,s.lw,s.lh);}
function drawGlow(ctx,name,x,y,w,h,a){ctx.globalAlpha=a;ctx.drawImage(GL[name],x-w/2,y-(h||w)/2,w,h||w);}

/* ================= GAME STATE ================= */
const canvas=$('game'),ctx=canvas.getContext('2d',{alpha:false}),stage=$('stage'),fit=$('fit');
let Q=1,state='menu',paused=false;
const KEY='novaStrikeHighScore';
const G={score:0,hi:0,wave:1,shake:0,flash:0,hurt:0,ts:1,target:null,targetT:0,bgSpeed:1,bgSpeedT:1};
try{G.hi=parseInt(localStorage.getItem(KEY)||'0',10)||0;}catch(e){}
const P={x:W/2,y:H-100,vx:0,vy:0,hp:100,max:100,shield:0,weapon:0,cool:0,hit:0,inv:0,ram:0,blink:0,dead:false,deadT:0,muzzle:0,god:false,shieldHit:0,trail:0};
const PSPEED=340,PR=13,FINAL_WAVE=5;
let enemies=[],pB=[],eB=[],parts=[],debris=[],rings=[],floaters=[],pickups=[],asts=[],beams=[],boss=null;
let waveQ=[],interT=0,waveActive=false,spawnT=0,astT=5,warnT=0,endT=0;

const ET={
  scout:{name:'SCOUT',hp:20,r:15,h:48,score:100,spr:'scout',col:'red'},
  gunner:{name:'GUNSHIP',hp:55,r:20,h:60,score:150,spr:'gunner',col:'green'},
  heavy:{name:'HEAVY CRUISER',hp:150,r:36,h:96,score:250,spr:'heavy',col:'orange'},
  adv:{name:'PHANTOM X',hp:120,r:28,h:76,score:500,spr:'adv',col:'pink'}
};
const WAVES=[{scout:8},{scout:8,gunner:4},{scout:6,gunner:5,heavy:2},{scout:8,gunner:5,heavy:3,adv:2},{scout:8,gunner:6,heavy:3,adv:4}];
const BK={red:{spr:'oRed',r:6,dmg:8},amber:{spr:'oAmb',r:7,dmg:11},big:{spr:'oBig',r:11,dmg:16},pink:{spr:'oPink',r:6.5,dmg:9},boss:{spr:'oBoss',r:8,dmg:12},hot:{spr:'oHot',r:8,dmg:14}};
const diff=()=>1+(G.wave-1)*0.1+G.score/12000;   // difficulty rises with wave AND score

/* ---------- HUD helpers ---------- */
const cache={};
const setText=(el,k,v)=>{if(cache[k]!==v){cache[k]=v;el.textContent=v;}};
const setW=(el,k,p)=>{p=Math.round(clamp(p,0,100)*10)/10;if(cache[k]!==p){cache[k]=p;el.style.width=p+'%';}};
function banner(text,sub,cls){const b=$('banner');b.className='';b.innerHTML='<b>'+text+'</b>'+(sub?'<small>'+sub+'</small>':'');void b.offsetWidth;b.className='show '+(cls||'');}
function saveHi(){try{localStorage.setItem(KEY,String(G.hi));}catch(e){}}
function addScore(n){G.score+=n;if(G.score>G.hi){G.hi=G.score;saveHi();}}

/* ---------- visual effects ---------- */
function floater(x,y,text,col){floaters.push({x,y,text,col,life:1,vy:-45});}
function spark(x,y,n,a,spd){for(let i=0;i<n&&parts.length<650;i++){const an=rand(0,TAU),s=rand(40,spd||200);parts.push({x,y,vx:Math.cos(an)*s,vy:Math.sin(an)*s,life:rand(.15,.4),max:.4,s0:rand(5,9),s1:0,a:a||'white',b:a||'white',drag:2.5,add:true});}}
function ringFx(x,y,R,col,life){rings.push({x,y,r:6,R,life:life||.5,max:life||.5,col:col||'255,220,160'});}
/* Layered explosion: fireball + sparks + smoke + debris + shockwave (+ screen flash for big ones) */
function explode(x,y,size,tint){
  Snd.explosion(size);
  const n=Math.round(10+size*14),f=0.6+size*0.5;
  for(let i=0;i<n&&parts.length<650;i++){const a=rand(0,TAU),s=rand(30,160)*f;parts.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:rand(.4,.85)*(.7+size*.2),max:1,s0:rand(14,26)*f,s1:3,a:'white',b:tint||'orange',drag:1.8,add:true,sw:.4});}
  for(let i=0;i<8+size*5&&parts.length<650;i++){const a=rand(0,TAU),s=rand(80,300)*f;parts.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:rand(.3,.7),max:.7,s0:rand(5,9),s1:0,a:'yellow',b:'yellow',drag:2,add:true});}
  for(let i=0;i<4+size*2&&parts.length<650;i++){const a=rand(0,TAU),s=rand(10,60);parts.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:rand(.8,1.5),max:1.5,s0:10,s1:rand(34,60)*f,a:'smoke',b:'smoke',drag:1.2,add:false,al:.5});}
  for(let i=0;i<5+size*3;i++){const a=rand(0,TAU),s=rand(60,220)*f;debris.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,rot:rand(0,TAU),vr:rand(-9,9),len:rand(4,10)*(.6+size*.25),life:rand(.5,1.1),max:1.1,col:tint==='pink'?'#e07bff':tint==='green'?'#7dffb5':tint==='red'?'#ff7a8a':'#ffb347'});}
  ringFx(x,y,36+size*42,tint==='pink'?'255,140,255':'255,210,150',.45+size*.05);
  G.shake=Math.max(G.shake,size*3.2);if(size>=3)G.flash=Math.max(G.flash,Math.min(1,.2+size*.12));
}
function clearBullets(){for(const b of eB)spark(b.x,b.y,2,'pink',90);eB.length=0;}

/* ---------- enemy helpers ---------- */
function eShot(x,y,ang,sp,kind){const k=BK[kind],f=Math.min(1.3,1+(diff()-1)*0.25);eB.push({x,y,vx:Math.cos(ang)*sp*f,vy:Math.sin(ang)*sp*f,r:k.r,dmg:k.dmg,spr:SPR[k.spr],age:0});}
const aimAt=(x,y)=>Math.atan2(P.y-y,P.x-x);
function buildWave(n){const d=WAVES[Math.min(n-1,WAVES.length-1)],q=[];for(const k in d)for(let i=0;i<d[k];i++)q.push(k);
  for(let i=q.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[q[i],q[j]]=[q[j],q[i]];}return q;}
function spawnEnemy(type,x,y,pat){
  const T=ET[type],d=diff(),hp=Math.round(T.hp*(1+(d-1)*0.5));
  const e={type,T,x,y:y===undefined?-50:y,x0:x,hp,max:hp,age:0,ph:rand(0,TAU),fireT:rand(.8,1.8),flash:0,dead:false,leaving:false,
    pat:pat===undefined?Math.floor(Math.random()*3):pat,vy:110,yT:type==='heavy'?rand(110,150):rand(90,220),volley:0,burst:0,burstT:0,charge:0,special:0,
    canShoot:type!=='scout'||G.wave>=3};
  if(type==='scout')e.fireT=rand(1,3);
  if(type==='adv')e.fireT=2.2;
  enemies.push(e);return e;
}
function spawnFromQueue(){
  const t=waveQ.pop();let x=rand(70,W-70);if(t==='heavy')x=rand(160,W-160);
  spawnEnemy(t,x);
  if(t==='scout'&&Math.random()<.4&&waveQ.length&&waveQ[waveQ.length-1]==='scout'){waveQ.pop();spawnEnemy('scout',clamp(x+rand(-90,90),40,W-40));}
}
function drop(x,y,kind){pickups.push({x,y,kind,age:0,spr:SPR['pk_'+kind]});}
function maybeDrop(e){
  const ch={scout:.07,gunner:.15,heavy:.5,adv:.55}[e.type];
  if(Math.random()<ch){const r=Math.random(),need=P.hp<55;drop(e.x,e.y,r<(need?.6:.35)?'health':r<(need?.8:.7)?'shield':'weapon');}
}
function killEnemy(e){
  if(e.dead)return;e.dead=true;addScore(e.T.score);floater(e.x,e.y-10,'+'+e.T.score,'#ffe27a');
  explode(e.x,e.y,e.type==='heavy'?2.6:e.type==='adv'?2.2:e.type==='gunner'?1.5:1,e.T.col);maybeDrop(e);
}
function dmgEnemy(e,d,x,y){e.hp-=d;e.flash=.08;G.target=e;G.targetT=2.5;spark(x,y,3,'cyan',140);if(e.hp<=0)killEnemy(e);}

/* ---------- asteroids ---------- */
const AST=[{r:34,hp:60,dmg:22,sc:30},{r:22,hp:30,dmg:14,sc:20},{r:12,hp:12,dmg:8,sc:10}];
function spawnAst(x,y,size,vx,vy){const A=AST[size];asts.push({x,y,size,r:A.r*.85,hp:A.hp,vx:vx===undefined?rand(-40,40):vx,vy:vy===undefined?rand(70,130):vy,rot:rand(0,TAU),vr:rand(-1.5,1.5),spr:SPR.ast[size][Math.floor(Math.random()*3)],dead:false});}
function breakAst(a){a.dead=true;addScore(AST[a.size].sc);explode(a.x,a.y,.5+(2-a.size)*.35,'orange');
  if(a.size<2){for(let i=0;i<2;i++)spawnAst(a.x+rand(-8,8),a.y,a.size+1,a.vx+(i?60:-60),a.vy*.9);}}

/* ---------- player damage / pickups ---------- */
function killPlayer(){P.dead=true;P.deadT=0;explode(P.x,P.y,3.6,'orange');G.shake=18;}
function hurtPlayer(d,x,y){
  if(P.dead||P.god)return false;
  if(P.shield>0){spark(x===undefined?P.x:x,y===undefined?P.y:y,5,'cyan',160);Snd.shield();P.shieldHit=.2;return false;}
  if(P.inv>0)return false;
  P.hp-=d;P.hit=.28;P.blink=.7;P.inv=.12;G.shake=Math.max(G.shake,8);G.hurt=.5;
  floater(P.x,P.y-32,'-'+Math.round(d),'#ff5a6e');Snd.hit();spark(P.x,P.y,10,'red',200);
  if(P.hp<=0){P.hp=0;killPlayer();}
  return true;
}
function collect(p){
  Snd.powerup();ringFx(P.x,P.y,50,'120,255,200',.4);
  if(p.kind==='health'){P.hp=Math.min(P.max,P.hp+30);floater(P.x,P.y-34,'+30 HP','#43ff9a');}
  else if(p.kind==='shield'){P.shield=8;floater(P.x,P.y-34,'SHIELD','#27e8ff');}
  else{P.weapon=10;floater(P.x,P.y-34,'TRIPLE SHOT','#ffb340');}
}

/* ================= INPUT ================= */
const keys={};
const inPlay=()=>state==='playing'||state==='warning'||state==='boss';

/* ================= BACKGROUND STATE ================= */
const BG={neb:0,stars:[],planets:[],rocks:[]};
(function(){
  const L=[[70,14,.8,.5],[45,36,1.2,.7],[25,80,1.8,.95]];
  L.forEach((l,i)=>{for(let k=0;k<l[0];k++)BG.stars.push({x:rand(0,W),y:rand(0,H),sp:l[1],s:l[2],a:l[3],tw:rand(0,TAU),c:i===2?'#cfeaff':i===1?'#ffffff':'#9fb4ff'});});
  [[700,170,12],[160,430,20],[860,540,28]].forEach((p,i)=>BG.planets.push({x:p[0],y:p[1],sp:p[2],spr:SPR.planets[i]}));
  for(let i=0;i<8;i++)BG.rocks.push({x:rand(0,W),y:rand(0,H),vy:rand(20,45),rot:rand(0,TAU),vr:rand(-.6,.6),k:Math.floor(rand(0,3)),s:rand(.4,.7)});
})();
function updateBg(dt){
  G.bgSpeed+=(G.bgSpeedT-G.bgSpeed)*Math.min(1,dt*2);const m=G.bgSpeed;
  BG.neb+=dt*10*m;
  for(const s of BG.stars){s.y+=s.sp*m*dt;if(s.y>H){s.y=-4;s.x=rand(0,W);}}
  for(const p of BG.planets){p.y+=p.sp*dt*(.6+m*.4);if(p.y>H+p.spr.lh){p.y=-p.spr.lh;p.x=rand(100,W-100);}}
  for(const r of BG.rocks){r.y+=r.vy*dt*m;r.rot+=r.vr*dt;if(r.y>H+40){r.y=-40;r.x=rand(0,W);}}
}

/* ================= WAVES & STATE FLOW ================= */
function clearWorld(){enemies.length=pB.length=eB.length=parts.length=debris.length=rings.length=floaters.length=pickups.length=asts.length=beams.length=0;boss=null;G.target=null;}
function showScreen(id){['menu','pauseScr','overScr','winScr'].forEach(s=>{$(s).hidden=s!==id;});}
function setState(s){state=s;stage.dataset.mode=s;}
function beginWave(n){G.wave=n;waveQ=buildWave(n);interT=2.4;waveActive=false;banner('WAVE '+n,n===FINAL_WAVE?'FINAL WAVE':'HOSTILES INCOMING');}
function resetGame(){
  clearWorld();
  G.score=0;G.wave=1;G.shake=0;G.flash=0;G.hurt=0;G.ts=1;G.bgSpeedT=1;
  Object.assign(P,{x:W/2,y:H-100,vx:0,vy:0,hp:100,shield:0,weapon:0,cool:0,hit:0,inv:0,ram:0,blink:0,dead:false,deadT:0,muzzle:0,god:false,shieldHit:0});
  paused=false;showScreen(null);$('bossBar').hidden=true;$('warn').hidden=true;$('btnPause').textContent='Pause';
  Snd.setIntense(false);Snd.setDuck(1);astT=rand(4,7);endT=0;setState('playing');beginWave(1);
  stage.focus({preventScroll:true});
}
function showMenu(){clearWorld();$('menuHi').textContent=G.hi.toLocaleString();paused=false;showScreen('menu');$('bossBar').hidden=true;$('warn').hidden=true;$('banner').className='';Snd.setIntense(false);Snd.setDuck(1);G.bgSpeedT=.8;setState('menu');}
function startGame(){Snd.init();Snd.unlock();Snd.startMusic();Snd.click();resetGame();}
function setPaused(p){
  if(!inPlay()||P.dead)return;paused=p;$('pauseScr').hidden=!p;$('btnPause').textContent=p?'Resume':'Pause';Snd.setDuck(p?.25:1);
}
function startBossWarning(){setState('warning');warnT=4.4;clearBullets();$('warn').hidden=false;G.bgSpeedT=3.4;Snd.alarm();}
function startBoss(){
  setState('boss');$('warn').hidden=true;$('bossBar').hidden=false;G.bgSpeedT=1.8;Snd.setIntense(true);Snd.bossAttack();
  boss={x:W/2,y:-190,py:-190,hp:3200,max:3200,state:'enter',t:0,phase:1,flash:0,atk:null,atkCd:1.2,tx:W/2,ty:135,moveT:2,last:'',ghost:100,dt:0,expT:0,fin:false,
    hits:[[0,0,62],[-80,2,44],[80,2,44],[-118,-18,30],[118,-18,30],[0,60,38]]};
  banner('OVERLORD DREADNOUGHT','FINAL BOSS');
}
function gameOver(){setState('gameover');saveHi();$('goScore').textContent=G.score.toLocaleString();$('goHi').textContent=G.hi.toLocaleString();$('goWave').textContent=G.wave;
  $('goNew').hidden=!(G.score>0&&G.score>=G.hi);showScreen('overScr');Snd.setDuck(.3);Snd.gameOver();G.bgSpeedT=.8;$('bossBar').hidden=true;$('warn').hidden=true;}
function victory(){setState('victory');saveHi();$('wnScore').textContent=G.score.toLocaleString();$('wnHi').textContent=G.hi.toLocaleString();$('wnHp').textContent=Math.round(P.hp)+' / '+P.max;
  $('wnNew').hidden=!(G.score>=G.hi);showScreen('winScr');Snd.setDuck(.35);Snd.victory();G.bgSpeedT=.8;$('bossBar').hidden=true;}

function updateWave(dt){
  if(interT>0){interT-=dt;if(interT<=0){waveActive=true;spawnT=.3;}}
  else if(waveActive){
    if(waveQ.length){spawnT-=dt;if(spawnT<=0){spawnFromQueue();spawnT=Math.max(.5,1.5-G.wave*.12)*rand(.8,1.2);}}
    else if(enemies.length===0){
      waveActive=false;
      if(G.wave>=FINAL_WAVE)startBossWarning();
      else{if(P.hp<70)drop(rand(120,W-120),-20,'health');beginWave(G.wave+1);}
    }
  }
  astT-=dt;if(astT<=0&&interT<=0){spawnAst(rand(40,W-40),-50,Math.random()<.5?0:1);astT=rand(5,9)*(1.3-Math.min(.5,G.wave*.06));}
}

/* ================= PLAYER ================= */
function firePlayer(){
  P.cool=P.weapon>0?.115:.15;P.muzzle=.07;const mx=P.x,my=P.y-12;
  pB.push({x:mx-9.6,y:my,vx:0,vy:-820,dmg:10},{x:mx+9.6,y:my,vx:0,vy:-820,dmg:10});
  if(P.weapon>0)pB.push({x:mx-12,y:my+4,vx:-190,vy:-790,dmg:8},{x:mx+12,y:my+4,vx:190,vy:-790,dmg:8});
  Snd.laser();
}
function updatePlayer(dt){
  if(P.dead){P.deadT+=dt;if(P.deadT>1.6&&state!=='gameover'&&state!=='victory')gameOver();return;}
  let ix=(keys.ArrowRight||keys.KeyD?1:0)-(keys.ArrowLeft||keys.KeyA?1:0),iy=(keys.ArrowDown||keys.KeyS?1:0)-(keys.ArrowUp||keys.KeyW?1:0);
  if(ix&&iy){ix*=.7071;iy*=.7071;}
  const k=Math.min(1,dt*12);P.vx+=(ix*PSPEED-P.vx)*k;P.vy+=(iy*PSPEED-P.vy)*k;
  P.x=clamp(P.x+P.vx*dt,34,W-34);P.y=clamp(P.y+P.vy*dt,170,H-40);
  for(const t of ['cool','hit','inv','ram','blink','muzzle','shieldHit'])if(P[t]>0)P[t]-=dt;
  if(P.shield>0)P.shield-=dt;if(P.weapon>0)P.weapon-=dt;
  if(keys.Space&&P.cool<=0&&inPlay())firePlayer();
  P.trail-=dt;if(P.trail<=0){P.trail=.03;for(const s of [-5,5])if(parts.length<650)parts.push({x:P.x+s,y:P.y+22,vx:rand(-15,15),vy:rand(120,200),life:.25,max:.25,s0:11,s1:2,a:'cyan',b:'orange',add:true,drag:0,sw:.5});}
}

/* ================= ENEMIES ================= */
function updateEnemy(e,dt){
  e.age+=dt;if(e.flash>0)e.flash-=dt;
  if(e.age>34)e.leaving=true;
  if(e.leaving){e.y+=230*dt;return;}
  const d=diff(),fr=Math.sqrt(d);
  switch(e.type){
    case 'scout':
      if(e.pat===0){e.y+=(150+G.wave*12)*dt;e.x=clamp(e.x0+Math.sin(e.age*3.2+e.ph)*85,30,W-30);}
      else if(e.pat===1){e.vy=Math.min(430,e.vy+260*dt);e.y+=e.vy*dt;e.x+=clamp(P.x-e.x,-1,1)*70*dt;}
      else{e.y+=(120+G.wave*10)*dt;e.x=clamp(e.x0+Math.sin(e.age*1.5+e.ph)*170,30,W-30);}
      if(e.canShoot&&e.y>0){e.fireT-=dt;if(e.fireT<=0){e.fireT=rand(2.4,3.6)/fr;eShot(e.x,e.y+18,aimAt(e.x,e.y),260,'red');Snd.enemyShot();}}
      break;
    case 'gunner':
      if(e.y<e.yT)e.y+=130*dt;else{e.x=clamp(e.x0+Math.sin(e.age*1.1+e.ph)*190,40,W-40);e.y=e.yT+Math.sin(e.age*2+e.ph)*14;}
      if(e.burstT>0){e.burstT-=dt;if(e.burstT<=0){eShot(e.x,e.y+24,aimAt(e.x,e.y),300,'red');Snd.enemyShot();}}
      e.fireT-=dt;if(e.fireT<=0&&e.y>20){e.fireT=rand(1.1,1.9)/fr;eShot(e.x,e.y+24,aimAt(e.x,e.y),300,'red');Snd.enemyShot();if(G.wave>=2)e.burstT=.18;}
      break;
    case 'heavy':
      if(e.y<e.yT)e.y+=60*dt;else{e.x=clamp(e.x0+Math.sin(e.age*.55+e.ph)*120,60,W-60);e.y=e.yT+Math.sin(e.age*.9)*10;}
      e.fireT-=dt;if(e.fireT<=0&&e.y>30){e.fireT=rand(2,2.8)/fr;e.volley++;const a=aimAt(e.x,e.y);
        for(let k=-1;k<=1;k++)eShot(e.x+k*22,e.y+34,a+k*.26,240,'amber');
        if(e.volley%3===0)eShot(e.x,e.y+36,a,170,'big');Snd.enemyShot();}
      break;
    case 'adv':{
      const tx=clamp(W/2+Math.sin(e.age*.75+e.ph)*320,50,W-50),ty=140+Math.sin(e.age*1.5+e.ph)*55,k=Math.min(1,dt*3);
      e.x+=(tx-e.x)*k;e.y+=(ty-e.y)*k;
      if(e.charge>0){e.charge-=dt;if(e.charge<=0){
        if(e.special===0){const n=14,o=rand(0,TAU);for(let i=0;i<n;i++)eShot(e.x,e.y,o+i/n*TAU,190,'pink');}
        else{const a=aimAt(e.x,e.y);for(let i=-2;i<=2;i++)eShot(e.x,e.y+20,a+i*.18,330,'pink');}
        Snd.enemyShot();e.fireT=rand(2.4,3.2)/fr;e.special^=1;}}
      else{e.fireT-=dt;if(e.fireT<=0&&e.y>40)e.charge=.55;}
      break;}
  }
}

/* ================= BOSS ================= */
function bossAttackStart(name){boss.atk={name,t:0,n:0,tt:0,ang:rand(0,TAU)};boss.last=name;Snd.bossAttack();}
function pickAttack(){
  const ph=boss.phase,pool=ph===1?['fan','ring','curtain']:ph===2?['fan','spiral','ring2','beam','curtain','minions']:['spiral','beam3','ring2','curtain','fan','minions'];
  let n;do{n=pool[Math.floor(Math.random()*pool.length)];}while(n===boss.last&&pool.length>1);
  if(n==='minions'&&enemies.length>4)n='fan';return n;
}
function bossRing(cnt,sp,off,kind){for(let i=0;i<cnt;i++)eShot(boss.x,boss.py+20,off+i/cnt*TAU,sp,kind||'boss');}
function updateAttack(dt){
  const a=boss.atk,ph=boss.phase;a.t+=dt;
  switch(a.name){
    case 'fan':
      if(a.t>=a.n*.5&&a.n<4){a.n++;const cnt=ph===1?5:ph===2?7:9,base=aimAt(boss.x,boss.py+60);for(let i=0;i<cnt;i++)eShot(boss.x,boss.py+60,base+(i-(cnt-1)/2)*.17,260+30*ph,'boss');Snd.enemyShot();}
      if(a.t>2.1)boss.atk=null;break;
    case 'ring':case 'ring2':{
      const rows=a.name==='ring'?3:4,gap=a.name==='ring'?.7:.5;
      if(a.t>=a.n*gap&&a.n<rows){bossRing(a.name==='ring'?22:28,190+20*ph,a.n*.13+(a.n%2)*.1,a.n%2?'hot':'boss');a.n++;Snd.enemyShot();}
      if(a.t>rows*gap+.5)boss.atk=null;break;}
    case 'spiral':
      a.tt-=dt;if(a.tt<=0){a.tt=ph===3?.055:.075;a.ang+=.33;const arms=ph===3?3:2;for(let k=0;k<arms;k++)eShot(boss.x,boss.py+20,a.ang+k*TAU/arms,215,k?'hot':'boss');}
      if(a.t>3.2)boss.atk=null;break;
    case 'curtain':
      if(a.t>=a.n*.9&&a.n<2){const g=a.n?clamp(a.gap+(Math.random()<.5?-200:200),120,W-120):clamp(P.x+rand(-60,60),120,W-120);a.gap=g;a.n++;
        for(let x=24;x<W;x+=44)if(Math.abs(x-g)>85)eShot(x,-10,Math.PI/2,190,'boss');Snd.enemyShot();}
      if(a.t>2.2)boss.atk=null;break;
    case 'beam':case 'beam3':{
      const sched=a.name==='beam'?[0,1.2]:[0,.5,1];
      if(a.n<sched.length&&a.t>=sched[a.n]){const bx=a.n===0?P.x:a.n===1&&a.name==='beam3'?clamp(P.x-200,60,W-60):clamp(a.name==='beam3'?P.x+200:P.x,60,W-60);beams.push({x:bx,w:70,t:0,warn:1.1,act:.55,hit:false});a.n++;Snd.bossAttack();}
      if(a.t>3.2)boss.atk=null;break;}
    case 'minions':
      if(a.n===0){a.n=1;spawnEnemy('scout',boss.x-100,boss.py+30,1);spawnEnemy('scout',boss.x+100,boss.py+30,1);}
      if(a.t>1.2)boss.atk=null;break;
  }
}
function bossHit(x,y){for(const h of boss.hits){const r=h[2]+4;if(dist2(x,y,boss.x+h[0],boss.py+h[1])<r*r)return true;}return false;}
function startBossDeath(){
  boss.state='dying';boss.dt=0;boss.expT=0;boss.atk=null;boss.hp=0;addScore(2000);clearBullets();beams.length=0;P.god=true;G.ts=.35;
  for(const e of enemies)killEnemy(e);
  banner('BOSS DEFEATED!','+2000','gold long');Snd.bossDefeat();
}
function updateBoss(dt){
  boss.t+=dt;if(boss.flash>0)boss.flash-=dt;
  boss.py=boss.y+Math.sin(boss.t*2)*6;
  if(boss.state==='enter'){
    const k=Math.min(1,boss.t/3.4),e=1-Math.pow(1-k,3);boss.y=lerp(-190,135,e);G.shake=Math.max(G.shake,2.5*(1-k)+.5);
    if(k>=1){boss.state='fight';boss.y=135;}return;
  }
  if(boss.state==='dying'){
    boss.dt+=dt;boss.expT-=dt;G.shake=Math.max(G.shake,6);
    if(boss.expT<=0&&!boss.fin){boss.expT=.11;const h=boss.hits[Math.floor(Math.random()*boss.hits.length)];explode(boss.x+h[0]+rand(-30,30),boss.py+h[1]+rand(-30,30),rand(1,2.2),Math.random()<.5?'pink':'orange');}
    if(boss.dt>3&&!boss.fin){boss.fin=true;explode(boss.x,boss.py,5.5,'orange');explode(boss.x-60,boss.py,3,'pink');explode(boss.x+60,boss.py,3,'pink');G.flash=1;G.ts=.4;ringFx(boss.x,boss.py,260,'255,255,255',.9);}
    if(boss.dt>4.8)victory();
    return;
  }
  const r=boss.hp/boss.max,ph=r>.66?1:r>.33?2:3;
  if(ph!==boss.phase){boss.phase=ph;boss.atk=null;boss.atkCd=1.5;clearBullets();beams.length=0;ringFx(boss.x,boss.py,300,'255,80,140',.8);G.shake=14;Snd.bossAttack();
    banner('PHASE '+ph,ph===3?'RAGE MODE':'WEAPONS ONLINE');drop(rand(160,W-160),-20,'health');}
  boss.moveT-=dt;if(boss.moveT<=0){boss.moveT=rand(2,3.4)*(ph===3?.7:1);boss.tx=Math.random()<.3&&ph>=2?P.x:rand(170,W-170);boss.ty=rand(105,190);}
  const k=Math.min(1,dt*(1.2+.5*ph));boss.x+=(boss.tx-boss.x)*k;boss.y+=(boss.ty-boss.y)*k;
  if(boss.atk)updateAttack(dt);
  else{boss.atkCd-=dt;if(boss.atkCd<=0){bossAttackStart(pickAttack());boss.atkCd=rand(.9,1.5)*(ph===3?.55:ph===2?.8:1);}}
}
function dmgBoss(d,x,y){
  if(boss.state!=='fight'){spark(x,y,2,'cyan',100);return;}
  boss.hp-=d;boss.flash=.06;spark(x,y,3,'pink',150);
  if(boss.hp<=0)startBossDeath();
}

/* ================= WORLD UPDATE ================= */
function compact(arr){let j=0;for(let i=0;i<arr.length;i++)if(!arr[i].dead)arr[j++]=arr[i];arr.length=j;}
function updateWorld(dt){
  updatePlayer(dt);
  if(state==='playing')updateWave(dt);
  if(state==='warning'){warnT-=dt;if(warnT<=0)startBoss();}
  if(boss)updateBoss(dt);

  // player bullets vs enemies / asteroids / boss
  for(let i=pB.length-1;i>=0;i--){
    const b=pB[i];b.x+=b.vx*dt;b.y+=b.vy*dt;
    if(b.y<-40||b.x<-40||b.x>W+40){rm(pB,i);continue;}
    let hit=false;
    for(let j=0;j<enemies.length&&!hit;j++){const e=enemies[j];if(e.dead)continue;const rr=e.T.r+5;if(dist2(b.x,b.y,e.x,e.y)<rr*rr){dmgEnemy(e,b.dmg,b.x,b.y);hit=true;}}
    for(let j=0;j<asts.length&&!hit;j++){const a=asts[j];if(a.dead)continue;const rr=a.r+4;if(dist2(b.x,b.y,a.x,a.y)<rr*rr){a.hp-=b.dmg;spark(b.x,b.y,3,'orange',120);if(a.hp<=0)breakAst(a);hit=true;}}
    if(!hit&&boss&&boss.state!=='dying'&&bossHit(b.x,b.y)){dmgBoss(b.dmg,b.x,b.y);hit=true;}
    if(hit)rm(pB,i);
  }
  // enemies
  for(const e of enemies){if(!e.dead){updateEnemy(e,dt);
    if(!P.dead&&P.ram<=0&&dist2(e.x,e.y,P.x,P.y)<(e.T.r+PR)*(e.T.r+PR)){P.ram=.6;hurtPlayer(e.type==='heavy'?25:15,e.x,e.y);dmgEnemy(e,60,e.x,e.y);}
    if(e.y>H+90||e.x<-120||e.x>W+120)e.dead=true;}}
  compact(enemies);
  // asteroids
  for(const a of asts){if(a.dead)continue;a.x+=a.vx*dt;a.y+=a.vy*dt;a.rot+=a.vr*dt;
    if(!P.dead&&dist2(a.x,a.y,P.x,P.y)<(a.r+PR)*(a.r+PR)){hurtPlayer(AST[a.size].dmg,a.x,a.y);breakAst(a);}
    else if(a.y>H+70||a.x<-80||a.x>W+80)a.dead=true;}
  compact(asts);
  // boss body ram
  if(boss&&boss.state==='fight'&&!P.dead&&P.ram<=0&&bossHit(P.x,P.y)){P.ram=.7;hurtPlayer(20,P.x,P.y);}
  // enemy bullets vs player
  for(let i=eB.length-1;i>=0;i--){
    const b=eB[i];b.x+=b.vx*dt;b.y+=b.vy*dt;b.age+=dt;
    if(b.x<-40||b.x>W+40||b.y<-40||b.y>H+40){rm(eB,i);continue;}
    if(!P.dead&&dist2(b.x,b.y,P.x,P.y)<(b.r+PR)*(b.r+PR)){hurtPlayer(b.dmg,b.x,b.y);rm(eB,i);}
  }
  // boss beams (telegraph, then a single hit on contact)
  for(let i=beams.length-1;i>=0;i--){const b=beams[i];b.t+=dt;
    if(b.t>b.warn&&!b.hit&&!P.dead&&Math.abs(P.x-b.x)<b.w/2+10){b.hit=true;hurtPlayer(24,P.x,P.y);}
    if(b.t>b.warn+b.act)rm(beams,i);}
  // pickups
  for(let i=pickups.length-1;i>=0;i--){const p=pickups[i];p.age+=dt;p.y+=70*dt;
    if(!P.dead&&dist2(p.x,p.y,P.x,P.y)<30*30){collect(p);rm(pickups,i);}
    else if(p.y>H+30||p.age>14)rm(pickups,i);}
  // particles
  for(let i=parts.length-1;i>=0;i--){const p=parts[i];p.life-=dt;if(p.life<=0){rm(parts,i);continue;}
    const d=Math.max(0,1-p.drag*dt);p.vx*=d;p.vy*=d;p.x+=p.vx*dt;p.y+=p.vy*dt;}
  for(let i=debris.length-1;i>=0;i--){const p=debris[i];p.life-=dt;if(p.life<=0){rm(debris,i);continue;}p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=.98;p.vy*=.98;p.rot+=p.vr*dt;}
  for(let i=rings.length-1;i>=0;i--){const r=rings[i];r.life-=dt;if(r.life<=0){rm(rings,i);continue;}r.r=lerp(r.R,6,r.life/r.max);}
  for(let i=floaters.length-1;i>=0;i--){const f=floaters[i];f.life-=dt*1.1;f.y+=f.vy*dt;if(f.life<=0)rm(floaters,i);}
  // timers
  G.shake=Math.max(0,G.shake-dt*22);G.flash=Math.max(0,G.flash-dt*1.2);G.hurt=Math.max(0,G.hurt-dt*1.6);
  if(G.targetT>0)G.targetT-=dt;
  if(boss&&boss.state==='dying'&&boss.fin&&boss.dt>3.3)G.bgSpeedT=1;
}

function update(dt){
  const raw=dt;G.ts+=(1-G.ts)*Math.min(1,raw*1.2);dt*=G.ts;
  updateBg(dt);
  if(state==='menu')return;
  if(state==='warning')G.bgSpeedT=3.4;else if(state==='playing')G.bgSpeedT=1;
  updateWorld(dt);
}

/* ================= RENDERING ================= */
const bgGrad=ctx.createLinearGradient(0,0,0,H);bgGrad.addColorStop(0,'#04061a');bgGrad.addColorStop(1,'#0a0620');
function drawBackground(){
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.fillStyle=bgGrad;ctx.fillRect(0,0,W,H);
  const oy=BG.neb%1024;ctx.globalAlpha=.9;ctx.drawImage(SPR.neb,0,oy-1024);ctx.drawImage(SPR.neb,0,oy);ctx.globalAlpha=1;
  const t=performance.now()/1000,fast=G.bgSpeed>1.5;
  for(let i=0;i<BG.stars.length;i++){const s=BG.stars[i];if(s.sp>30)continue;
    ctx.globalAlpha=s.a*(.65+.35*Math.sin(t*2+s.tw));ctx.fillStyle=s.c;ctx.fillRect(s.x,s.y,s.s,s.s+(fast?s.sp*G.bgSpeed*.03:0));}
  ctx.globalAlpha=.95;for(const p of BG.planets)drawSpr(ctx,p.spr,p.x,p.y);
  ctx.globalAlpha=.35;for(const r of BG.rocks){const sp=SPR.ast[r.k][0],w=sp.lw*r.s,h=sp.lh*r.s;ctx.save();ctx.translate(r.x,r.y);ctx.rotate(r.rot);ctx.drawImage(sp,-w/2,-h/2,w,h);ctx.restore();}
  for(let i=0;i<BG.stars.length;i++){const s=BG.stars[i];if(s.sp<=30)continue;
    ctx.globalAlpha=s.a*(.7+.3*Math.sin(t*3+s.tw));ctx.fillStyle=s.c;ctx.fillRect(s.x,s.y,s.s,s.s+(fast?s.sp*G.bgSpeed*.05:0));}
  ctx.globalAlpha=1;
}
function hpBar(x,y,w,r){ // per-enemy HP bar
  ctx.fillStyle='rgba(0,0,0,.65)';ctx.fillRect(x-w/2-1,y-1,w+2,6);
  ctx.fillStyle=r>.6?'#43ff9a':r>.3?'#ffd23d':'#ff3b57';ctx.fillRect(x-w/2,y,w*clamp(r,0,1),4);
}
function drawEnemy(e){
  const T=e.T,s=SPR[T.spr];
  ctx.globalCompositeOperation='lighter';
  if(e.type==='scout')drawGlow(ctx,'orange',e.x,e.y-20,22,34,.85);
  else if(e.type==='gunner')drawGlow(ctx,'green',e.x,e.y-26,26,36,.8);
  else if(e.type==='heavy'){drawGlow(ctx,'orange',e.x-22,e.y-50,30,34,.8);drawGlow(ctx,'orange',e.x+22,e.y-50,30,34,.8);}
  else{const pu=.6+.4*Math.sin(e.age*6);drawGlow(ctx,'pink',e.x,e.y,50+10*pu,50+10*pu,.8);
    if(e.charge>0){const k=1-e.charge/.55;drawGlow(ctx,'white',e.x,e.y,40+k*90,40+k*90,.35+k*.5);}}
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  if(e.type==='adv'){ctx.save();ctx.translate(e.x,e.y);ctx.rotate(e.age*1.5);ctx.drawImage(SPR.advRing,-42,-42,84,84);ctx.restore();}
  drawSpr(ctx,s,e.x,e.y);
  if(e.flash>0){ctx.globalAlpha=clamp(e.flash/.08,0,1)*.85;drawSpr(ctx,SPR[T.spr+'W'],e.x,e.y);ctx.globalAlpha=1;}
  hpBar(e.x,e.y-T.h/2-12,Math.max(28,T.r*1.7),e.hp/e.max);
}
function drawBoss(){
  const b=boss,s=SPR.boss,x=b.x,y=b.py;if(b.fin)return;
  ctx.globalCompositeOperation='lighter';
  const fl=.7+.3*Math.sin(b.t*18);drawGlow(ctx,'orange',x-44,y-96,54,60,.8*fl);drawGlow(ctx,'orange',x+44,y-96,54,60,.8*fl);drawGlow(ctx,'purple',x,y-100,120,50,.5);
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  drawSpr(ctx,s,x,y);
  ctx.globalCompositeOperation='lighter';
  const pu=.6+.4*Math.sin(b.t*4),rage=b.phase===3;
  drawGlow(ctx,rage?'red':'pink',x,y-6,64+18*pu,64+18*pu,.95);drawGlow(ctx,'white',x,y-6,26,26,.9);
  if(b.atk)drawGlow(ctx,'pink',x,y+70,60+20*Math.sin(b.t*30),60,.5);
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  if(b.flash>0){ctx.globalAlpha=clamp(b.flash/.06,0,1)*.7;drawSpr(ctx,SPR.bossW,x,y);ctx.globalAlpha=1;}
}
function drawPlayer(){
  if(P.dead)return;
  if(P.blink>0&&Math.floor(P.blink*20)%2===0)ctx.globalAlpha=.4;
  ctx.save();ctx.translate(P.x,P.y);ctx.rotate(P.vx/PSPEED*.16);ctx.scale(.8,.8);
  ctx.globalCompositeOperation='lighter';
  const fl=26+rand(0,12);for(const s of [-6.5,6.5]){drawGlow(ctx,'cyan',s,28+fl*.35,18,fl*1.5,.9);drawGlow(ctx,'white',s,27,9,12,.9);}
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=P.blink>0&&Math.floor(P.blink*20)%2===0?.4:1;
  drawSpr(ctx,SPR.player,0,0);
  if(P.hit>0){ctx.globalAlpha=clamp(P.hit/.28,0,1)*.8;drawSpr(ctx,SPR.playerW,0,0);}
  ctx.globalCompositeOperation='lighter';
  if(P.muzzle>0){for(const s of [-12,12])drawGlow(ctx,'cyan',s,-18,34,34,.95);}
  ctx.restore();ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  if(P.shield>0){ // shield bubble (blinks in the last 2 seconds)
    const low=P.shield<2&&Math.floor(P.shield*8)%2===0;
    if(!low){const pu=.5+.5*Math.sin(performance.now()/120);ctx.globalCompositeOperation='lighter';
      ctx.strokeStyle='rgba(39,232,255,'+(.55+.3*pu+P.shieldHit*2)+')';ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(P.x,P.y,40,0,TAU);ctx.stroke();
      ctx.fillStyle='rgba(39,232,255,'+(.08+P.shieldHit)+')';ctx.fill();ctx.globalCompositeOperation='source-over';}
  }
}
function drawWorld(){
  for(const p of pickups){const bob=Math.sin(p.age*4)*3;if(p.age>11&&Math.floor(p.age*8)%2)continue;
    ctx.globalCompositeOperation='lighter';drawGlow(ctx,p.kind==='health'?'green':p.kind==='shield'?'cyan':'orange',p.x,p.y+bob,56,56,.5+.2*Math.sin(p.age*6));
    ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;drawSpr(ctx,p.spr,p.x,p.y+bob);}
  for(const a of asts){ctx.save();ctx.translate(a.x,a.y);ctx.rotate(a.rot);ctx.drawImage(a.spr,-a.spr.lw/2,-a.spr.lh/2,a.spr.lw,a.spr.lh);ctx.restore();}
  // boss beams
  for(const b of beams){ctx.globalCompositeOperation='lighter';
    if(b.t<b.warn){const k=b.t/b.warn,f=.12+.2*Math.abs(Math.sin(k*28));ctx.fillStyle='rgba(255,50,90,'+f+')';ctx.fillRect(b.x-b.w/2,0,b.w,H);ctx.fillStyle='rgba(255,120,150,.9)';ctx.fillRect(b.x-b.w/2,0,2,H);ctx.fillRect(b.x+b.w/2-2,0,2,H);}
    else{const k=(b.t-b.warn)/b.act,a=1-k*.4,gr=ctx.createLinearGradient(b.x-b.w/2,0,b.x+b.w/2,0);
      gr.addColorStop(0,'rgba(255,40,90,0)');gr.addColorStop(.3,'rgba(255,90,140,'+a+')');gr.addColorStop(.5,'rgba(255,255,255,'+a+')');gr.addColorStop(.7,'rgba(255,90,140,'+a+')');gr.addColorStop(1,'rgba(255,40,90,0)');
      ctx.fillStyle=gr;ctx.fillRect(b.x-b.w/2-10,0,b.w+20,H);}
    ctx.globalCompositeOperation='source-over';}
  for(const e of enemies)drawEnemy(e);
  if(boss)drawBoss();
  for(const b of eB)drawSpr(ctx,b.spr,b.x,b.y);
  for(const b of pB){if(b.vx===0)ctx.drawImage(SPR.pb,b.x-8,b.y-22,16,44);else{ctx.save();ctx.translate(b.x,b.y);ctx.rotate(Math.atan2(b.vx,-b.vy));ctx.drawImage(SPR.pb,-8,-22,16,44);ctx.restore();}}
  drawPlayer();
  // debris (normal blend)
  ctx.lineWidth=2;for(const d of debris){ctx.globalAlpha=clamp(d.life/d.max,0,1);ctx.strokeStyle=d.col;const c=Math.cos(d.rot)*d.len,s=Math.sin(d.rot)*d.len;ctx.beginPath();ctx.moveTo(d.x-c,d.y-s);ctx.lineTo(d.x+c,d.y+s);ctx.stroke();}
  ctx.globalAlpha=1;
  // smoke first, then additive fire/sparks
  for(const p of parts){if(p.add)continue;const k=1-p.life/p.max,sz=lerp(p.s0,p.s1,k);drawGlow(ctx,p.a,p.x,p.y,sz,sz,(p.al||.5)*(1-k));}
  ctx.globalCompositeOperation='lighter';
  for(const p of parts){if(!p.add)continue;const k=1-p.life/p.max,sz=Math.max(1,lerp(p.s0,p.s1,k));drawGlow(ctx,k<(p.sw||2)?p.a:p.b,p.x,p.y,sz*2.2,sz*2.2,clamp(p.life/p.max*1.4,0,1));}
  for(const r of rings){const a=r.life/r.max;ctx.strokeStyle='rgba('+r.col+','+a*.8+')';ctx.lineWidth=2+a*3;ctx.beginPath();ctx.arc(r.x,r.y,r.r,0,TAU);ctx.stroke();}
  ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  ctx.font='700 15px Orbitron,sans-serif';ctx.textAlign='center';
  for(const f of floaters){ctx.globalAlpha=clamp(f.life,0,1);ctx.fillStyle=f.col;ctx.fillText(f.text,f.x,f.y);}
  ctx.globalAlpha=1;
}
function render(){
  ctx.setTransform(Q,0,0,Q,0,0);
  drawBackground();
  ctx.save();if(G.shake>.3)ctx.translate(rand(-G.shake,G.shake),rand(-G.shake,G.shake));
  if(state==='menu'){ // showcase ship on the title screen
    const t=performance.now()/1000;ctx.save();ctx.translate(W/2+Math.sin(t*.8)*40,H-80+Math.sin(t*1.6)*8);ctx.scale(.8,.8);
    ctx.globalCompositeOperation='lighter';for(const s of [-6.5,6.5])drawGlow(ctx,'cyan',s,40,18,36+rand(0,10),.9);ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;drawSpr(ctx,SPR.player,0,0);ctx.restore();
  }else drawWorld();
  ctx.restore();
  if(G.hurt>0||(inPlay()&&P.hp<30&&!P.dead)){const low=P.hp<30&&!P.dead?.25+.15*Math.sin(performance.now()/160):0;ctx.globalAlpha=clamp(Math.max(G.hurt,low),0,1);ctx.drawImage(SPR.vig,0,0);ctx.globalAlpha=1;}
  if(G.flash>0){ctx.globalAlpha=clamp(G.flash,0,1)*.85;ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.globalAlpha=1;}
}

/* ================= HUD ================= */
const E={hpFill:$('hpFill'),hpText:$('hpText'),shPill:$('shPill'),shT:$('shT'),wpPill:$('wpPill'),wpT:$('wpT'),target:$('target'),tName:$('tName'),tHp:$('tHp'),tFill:$('tFill'),
  score:$('score'),hi:$('hi'),wave:$('wave'),bFill:$('bFill'),bGhost:$('bGhost'),bText:$('bText')};
function updateHud(){
  setText(E.hpText,'hp',Math.ceil(P.hp)+' / '+P.max);setW(E.hpFill,'hpw',P.hp/P.max*100);
  const low=P.hp<30;if(cache.low!==low){cache.low=low;E.hpFill.classList.toggle('low',low);}
  const sh=P.shield>0,wp=P.weapon>0;E.shPill.hidden=!sh;E.wpPill.hidden=!wp;
  if(sh)setText(E.shT,'sh',Math.ceil(P.shield)+'s');if(wp)setText(E.wpT,'wp',Math.ceil(P.weapon)+'s');
  setText(E.score,'sc',G.score.toLocaleString());setText(E.hi,'hi',G.hi.toLocaleString());setText(E.wave,'wv',String(G.wave));
  const t=G.target,show=!!(t&&!t.dead&&G.targetT>0);E.target.hidden=!show;
  if(show){setText(E.tName,'tn',t.T.name);setText(E.tHp,'th',Math.max(0,Math.ceil(t.hp))+' / '+t.max);setW(E.tFill,'tf',t.hp/t.max*100);}
  if(boss){const k=boss.state==='enter'?Math.min(1,boss.t/3.4):1,pct=boss.hp/boss.max*100*k;
    boss.ghost=Math.max(pct,boss.ghost-.35);if(boss.state==='enter')boss.ghost=pct;
    setW(E.bFill,'bf',pct);setW(E.bGhost,'bg',boss.ghost);
    setText(E.bText,'bt',boss.state==='enter'?'SYSTEMS CHARGING':'HULL '+Math.max(0,Math.ceil(boss.hp))+' / '+boss.max+'  ·  PHASE '+boss.phase);}
}

/* ================= SIZING ================= */
function resize(){
  const r=fit.getBoundingClientRect();let w=Math.max(320,Math.min(r.width,r.height*1.5));
  stage.style.width=w+'px';stage.style.height=(w/1.5)+'px';stage.style.fontSize=Math.max(7,16*w/W)+'px';
  Q=clamp(w*(window.devicePixelRatio||1)/W,.75,2);canvas.width=Math.round(W*Q);canvas.height=Math.round(H*Q);
}

/* ================= UI WIRING ================= */
function bind(id,fn){const el=$(id);el.addEventListener('click',()=>{Snd.unlock();fn();el.blur();});}
function updateSoundBtn(){const m=Snd.isMuted(),b=$('btnSound');b.textContent=m?'Sound off':'Sound on';b.setAttribute('aria-pressed',String(m));}
bind('btnStart',startGame);bind('btnRetry',resetGame);bind('btnAgain',resetGame);bind('btnRestart',resetGame);bind('btnRestart2',resetGame);
bind('btnPause',()=>setPaused(!paused));bind('btnResume',()=>setPaused(false));
['btnMenu2','btnMenu3','btnMenu4'].forEach(id=>bind(id,showMenu));
bind('btnSound',()=>{Snd.init();Snd.toggleMute();updateSoundBtn();});
const vol=$('vol');vol.addEventListener('input',()=>{Snd.init();Snd.setVolume(vol.value/100);});
['change','pointerup'].forEach(ev=>vol.addEventListener(ev,()=>vol.blur()));

window.addEventListener('keydown',e=>{
  const c=e.code;
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(c))e.preventDefault();
  if(e.repeat&&c!=='Space'){return;}
  keys[c]=true;
  if(c==='KeyP'||c==='Escape')setPaused(!paused);
  else if(c==='KeyM'){Snd.init();Snd.toggleMute();updateSoundBtn();}
  else if((c==='Enter'||c==='Space')&&state==='menu')startGame();
  else if(c==='KeyR'&&(state==='gameover'||state==='victory'))resetGame();
});
window.addEventListener('keyup',e=>{keys[e.code]=false;if(e.code==='Space')e.preventDefault();});
window.addEventListener('blur',()=>{for(const k in keys)keys[k]=false;});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&inPlay()&&!paused)setPaused(true);});
window.addEventListener('resize',resize);
if(window.ResizeObserver)new ResizeObserver(resize).observe(fit);
stage.addEventListener('pointerdown',()=>stage.focus({preventScroll:true}));

/* ================= MAIN LOOP ================= */
let lastT=performance.now();
function frame(now){
  requestAnimationFrame(frame);
  let dt=(now-lastT)/1000;lastT=now;if(!(dt>0))return;if(dt>.04)dt=.04;
  if(!paused)update(dt);
  render();updateHud();
}
$('menuHi').textContent=G.hi.toLocaleString();
setState('menu');showScreen('menu');resize();updateSoundBtn();
requestAnimationFrame(frame);
})();
