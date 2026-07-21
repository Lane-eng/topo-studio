const $ = id => document.getElementById(id);
const view = $('viewCanvas');
const vctx = view.getContext('2d');
const work = $('workCanvas');
const wctx = work.getContext('2d', {willReadFrequently:true});

let sourceImage = null;
let heightData = null;
let gridW = 0, gridH = 0;
let segmentsByLevel = [];
let currentFileName = 'topo-art';

const controls = [
  'mappingMode','levels','smooth','contrast','resolution','maskToggle','maskInset',
  'bgColor','lineColor','lineWidth','majorEvery','majorWidth','opacity','dashStyle',
  'transparentBg','showImage','softGlow','imageOpacity','imageBlur'
];

const presets = {
  minimal:{bg:'#ffffff',line:'#111111',lw:1.4,mw:2.5,opacity:100,dash:'solid',transparent:false,glow:false,show:false},
  blueprint:{bg:'#0f4168',line:'#acd9ef',lw:1.15,mw:2.1,opacity:90,dash:'solid',transparent:false,glow:false,show:false},
  neon:{bg:'#25262a',line:'#78d044',lw:1.8,mw:3.2,opacity:95,dash:'mixed',transparent:false,glow:true,show:false},
  greenbook:{bg:'#ffffff',line:'#171717',lw:1.2,mw:2.2,opacity:100,dash:'solid',transparent:false,glow:false,show:true},
  paper:{bg:'#eee7d6',line:'#5f4836',lw:1.15,mw:2.6,opacity:92,dash:'solid',transparent:false,glow:false,show:false},
  engraved:{bg:'#171717',line:'#f4f0e8',lw:.85,mw:1.65,opacity:100,dash:'solid',transparent:false,glow:false,show:false}
};

function syncOutputs(){
  $('levelsOut').value=$('levels').value;
  $('smoothOut').value=$('smooth').value;
  $('contrastOut').value=$('contrast').value;
  $('maskInsetOut').value=$('maskInset').value+'%';
  $('lineWidthOut').value=$('lineWidth').value;
  $('majorWidthOut').value=$('majorWidth').value;
  $('opacityOut').value=$('opacity').value+'%';
  $('imageOpacityOut').value=$('imageOpacity').value+'%';
  $('imageBlurOut').value=$('imageBlur').value+'px';
}
syncOutputs();

function setStatus(text){ $('status').textContent=text; }

function loadImageFile(file){
  const img = new Image();
  img.onload = ()=>{
    sourceImage=img;
    currentFileName=(file.name||'topo-art').replace(/\.[^.]+$/,'');
    $('emptyState').style.display='none';
    rebuild();
  };
  img.src=URL.createObjectURL(file);
}

$('imageInput').addEventListener('change',e=>{
  if(e.target.files[0]) loadImageFile(e.target.files[0]);
});
const dz=$('dropzone');
['dragenter','dragover'].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.add('drag')}));
['dragleave','drop'].forEach(ev=>dz.addEventListener(ev,e=>{e.preventDefault();dz.classList.remove('drag')}));
dz.addEventListener('drop',e=>{ if(e.dataTransfer.files[0]) loadImageFile(e.dataTransfer.files[0]); });

$('demoBtn').addEventListener('click',()=>{
  const c=document.createElement('canvas'); c.width=900;c.height=900;
  const x=c.getContext('2d');
  const g=x.createLinearGradient(0,0,900,900); g.addColorStop(0,'#f5f5f5');g.addColorStop(1,'#202020');
  x.fillStyle=g;x.fillRect(0,0,900,900);
  const blobs=[
    [210,180,150,'#fff'],[650,230,120,'#d8d8d8'],[680,690,180,'#050505'],
    [320,610,150,'#777'],[470,430,100,'#bcbcbc']
  ];
  blobs.forEach(([cx,cy,r,col])=>{const rg=x.createRadialGradient(cx,cy,0,cx,cy,r);rg.addColorStop(0,col);rg.addColorStop(1,'rgba(128,128,128,0)');x.fillStyle=rg;x.fillRect(cx-r,cy-r,r*2,r*2)});
  const img=new Image();img.onload=()=>{sourceImage=img;$('emptyState').style.display='none';rebuild()};img.src=c.toDataURL();
});

let rebuildTimer;
function scheduleRebuild(){
  syncOutputs();
  clearTimeout(rebuildTimer);
  rebuildTimer=setTimeout(()=>{
    const expensive=['mappingMode','levels','smooth','contrast','resolution','maskToggle','maskInset'];
    rebuild();
  },80);
}
controls.forEach(id=>{
  $(id).addEventListener('input',()=>{
    syncOutputs();
    if(['bgColor','lineColor','lineWidth','majorEvery','majorWidth','opacity','dashStyle','transparentBg','showImage','softGlow','imageOpacity','imageBlur'].includes(id)) render();
    else scheduleRebuild();
  });
  $(id).addEventListener('change',scheduleRebuild);
});

document.querySelectorAll('.preset').forEach(btn=>btn.addEventListener('click',()=>{
  document.querySelectorAll('.preset').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  const p=presets[btn.dataset.preset];
  $('bgColor').value=p.bg;$('lineColor').value=p.line;$('lineWidth').value=p.lw;
  $('majorWidth').value=p.mw;$('opacity').value=p.opacity;$('dashStyle').value=p.dash;
  $('transparentBg').checked=p.transparent;$('softGlow').checked=p.glow;$('showImage').checked=p.show;
  syncOutputs();render();
}));

function rebuild(){
  if(!sourceImage) return;
  setStatus('Analyzing image…');
  requestAnimationFrame(()=>{
    buildHeightMap();
    buildContours();
    render();
    setStatus(`${segmentsByLevel.reduce((n,a)=>n+a.length,0).toLocaleString()} contour segments generated`);
  });
}

function buildHeightMap(){
  const maxDim=+$('resolution').value;
  const aspect=sourceImage.width/sourceImage.height;
  gridW=aspect>=1?maxDim:Math.round(maxDim*aspect);
  gridH=aspect>=1?Math.round(maxDim/aspect):maxDim;
  work.width=gridW;work.height=gridH;
  wctx.clearRect(0,0,gridW,gridH);
  wctx.drawImage(sourceImage,0,0,gridW,gridH);
  let img=wctx.getImageData(0,0,gridW,gridH);
  let a=new Float32Array(gridW*gridH);
  const mode=$('mappingMode').value;
  for(let i=0,j=0;i<img.data.length;i+=4,j++){
    let lum=(.2126*img.data[i]+.7152*img.data[i+1]+.0722*img.data[i+2])/255;
    if(mode==='inverse') lum=1-lum;
    a[j]=lum;
  }
  if(mode==='edges'){
    const e=new Float32Array(a.length);
    for(let y=1;y<gridH-1;y++) for(let x=1;x<gridW-1;x++){
      const i=y*gridW+x;
      const gx=a[i+1]-a[i-1], gy=a[i+gridW]-a[i-gridW];
      e[i]=Math.min(1,Math.sqrt(gx*gx+gy*gy)*7);
    }
    a=e;
  }
  const passes=+$('smooth').value;
  for(let p=0;p<passes;p++) a=blurPass(a,gridW,gridH);
  const contrast=+$('contrast').value;
  for(let i=0;i<a.length;i++) a[i]=Math.max(0,Math.min(1,(a[i]-.5)*contrast+.5));
  heightData=a;
}

function blurPass(src,w,h){
  const dst=new Float32Array(src.length);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    let sum=0,n=0;
    for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)
      for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){sum+=src[yy*w+xx];n++}
    dst[y*w+x]=sum/n;
  }
  return dst;
}

function insideMask(x,y){
  if(!$('maskToggle').checked) return true;
  const inset=+$('maskInset').value/100;
  const nx=(x/(gridW-1)-.5)/(0.5-inset*.5);
  const ny=(y/(gridH-1)-.5)/(0.5-inset*.5);
  return nx*nx+ny*ny<=1;
}

function interp(v1,v2,t){
  const d=v2-v1;
  return Math.abs(d)<1e-8?.5:(t-v1)/d;
}

function buildContours(){
  const levels=+$('levels').value;
  segmentsByLevel=[];
  for(let li=1;li<=levels;li++){
    const t=li/(levels+1), segs=[];
    for(let y=0;y<gridH-1;y++) for(let x=0;x<gridW-1;x++){
      if(!insideMask(x+.5,y+.5)) continue;
      const i=y*gridW+x;
      const a=heightData[i], b=heightData[i+1], c=heightData[i+gridW+1], d=heightData[i+gridW];
      const code=(a>=t?8:0)|(b>=t?4:0)|(c>=t?2:0)|(d>=t?1:0);
      if(code===0||code===15) continue;
      const pts={
        top:[x+interp(a,b,t),y],
        right:[x+1,y+interp(b,c,t)],
        bottom:[x+interp(d,c,t),y+1],
        left:[x,y+interp(a,d,t)]
      };
      const add=(p,q)=>segs.push([p,q]);
      switch(code){
        case 1:add(pts.left,pts.bottom);break;
        case 2:add(pts.bottom,pts.right);break;
        case 3:add(pts.left,pts.right);break;
        case 4:add(pts.top,pts.right);break;
        case 5:add(pts.top,pts.left);add(pts.bottom,pts.right);break;
        case 6:add(pts.top,pts.bottom);break;
        case 7:add(pts.top,pts.left);break;
        case 8:add(pts.top,pts.left);break;
        case 9:add(pts.top,pts.bottom);break;
        case 10:add(pts.top,pts.right);add(pts.left,pts.bottom);break;
        case 11:add(pts.top,pts.right);break;
        case 12:add(pts.left,pts.right);break;
        case 13:add(pts.bottom,pts.right);break;
        case 14:add(pts.left,pts.bottom);break;
      }
    }
    segmentsByLevel.push(segs);
  }
}

function setupCanvas(ctx,canvas,w=1200,h=1200){
  canvas.width=w;canvas.height=h;
  ctx.clearRect(0,0,w,h);
  if(!$('transparentBg').checked){ctx.fillStyle=$('bgColor').value;ctx.fillRect(0,0,w,h)}
}

function render(target=view, ctx=vctx, size=1200){
  setupCanvas(ctx,target,size,size);
  const pad=size*.055;
  const drawW=size-pad*2, drawH=size-pad*2;
  let sx=drawW/gridW, sy=drawH/gridH;
  const s=Math.min(sx,sy);
  const ox=(size-gridW*s)/2, oy=(size-gridH*s)/2;

  if($('showImage').checked && sourceImage){
    ctx.save();
    ctx.globalAlpha=+$('imageOpacity').value/100;
    ctx.filter=`blur(${$('imageBlur').value}px)`;
    if($('maskToggle').checked){
      const inset=+$('maskInset').value/100;
      ctx.beginPath();ctx.ellipse(size/2,size/2,gridW*s*(.5-inset*.5),gridH*s*(.5-inset*.5),0,0,Math.PI*2);ctx.clip();
    }
    ctx.drawImage(sourceImage,ox,oy,gridW*s,gridH*s);
    ctx.restore();
  }

  ctx.save();
  ctx.translate(ox,oy);ctx.scale(s,s);
  ctx.strokeStyle=$('lineColor').value;
  ctx.globalAlpha=+$('opacity').value/100;
  ctx.lineJoin='round';ctx.lineCap='round';
  const every=+$('majorEvery').value;
  const base=+$('lineWidth').value/s;
  const major=+$('majorWidth').value/s;
  const dash=$('dashStyle').value;
  if($('softGlow').checked){ctx.shadowColor=$('lineColor').value;ctx.shadowBlur=8/s}
  segmentsByLevel.forEach((segs,idx)=>{
    const isMajor=every>0 && ((idx+1)%every===0);
    ctx.lineWidth=isMajor?major:base;
    if(dash==='short')ctx.setLineDash([5/s,4/s]);
    else if(dash==='long')ctx.setLineDash([14/s,8/s]);
    else if(dash==='mixed'&&!isMajor)ctx.setLineDash([7/s,6/s]);
    else ctx.setLineDash([]);
    ctx.beginPath();
    for(const [p,q] of segs){ctx.moveTo(p[0],p[1]);ctx.lineTo(q[0],q[1])}
    ctx.stroke();
  });
  ctx.restore();
}

function exportPNG(){
  if(!sourceImage)return;
  const c=document.createElement('canvas'),x=c.getContext('2d');
  render(c,x,4000);
  const a=document.createElement('a');a.download=currentFileName+'-topo.png';a.href=c.toDataURL('image/png');a.click();
}
$('exportPng').addEventListener('click',exportPNG);

function exportSVG(){
  if(!sourceImage)return;
  const size=4000,pad=size*.055;
  const s=Math.min((size-pad*2)/gridW,(size-pad*2)/gridH);
  const ox=(size-gridW*s)/2,oy=(size-gridH*s)/2;
  const every=+$('majorEvery').value;
  const opacity=+$('opacity').value/100;
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">`;
  if(!$('transparentBg').checked)svg+=`<rect width="100%" height="100%" fill="${$('bgColor').value}"/>`;
  segmentsByLevel.forEach((segs,idx)=>{
    const major=every>0&&((idx+1)%every===0);
    const sw=major?+$('majorWidth').value:+$('lineWidth').value;
    let dash='';
    const ds=$('dashStyle').value;
    if(ds==='short')dash=' stroke-dasharray="5 4"';
    if(ds==='long')dash=' stroke-dasharray="14 8"';
    if(ds==='mixed'&&!major)dash=' stroke-dasharray="7 6"';
    let d='';
    for(const [p,q] of segs)d+=`M ${(ox+p[0]*s).toFixed(2)} ${(oy+p[1]*s).toFixed(2)} L ${(ox+q[0]*s).toFixed(2)} ${(oy+q[1]*s).toFixed(2)} `;
    svg+=`<path d="${d}" fill="none" stroke="${$('lineColor').value}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"${dash}/>`;
  });
  svg+='</svg>';
  const blob=new Blob([svg],{type:'image/svg+xml'});
  const a=document.createElement('a');a.download=currentFileName+'-topo.svg';a.href=URL.createObjectURL(blob);a.click();
}
$('exportSvg').addEventListener('click',exportSVG);

window.addEventListener('resize',()=>render());
