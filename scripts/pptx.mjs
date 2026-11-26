#!/usr/bin/env node
/** 宇苹果 PPTX 导出：文本与简单容器保持原生可编辑，SVG 与复杂装饰按高清图片插入。 */
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
const WIDTH=1920,HEIGHT=1080;
const PX_PER_IN=144; // 1920px -> 13.333in（标准 16:9 宽屏）
const PT_PER_PX=0.5; // 1920px -> 960pt，字号与坐标同比例换算
const inOf=px=>px/PX_PER_IN;
const ptOf=px=>px*PT_PER_PX;
const round=(n,d=4)=>Number(n.toFixed(d));

function gradFillXml(g){
  const gs=g.stops.map(s=>`<a:gs pos="${Math.round(s.pos*100000)}"><a:srgbClr val="${s.hex}">${s.a<1?`<a:alpha val="${Math.round(s.a*100000)}"/>`:''}</a:srgbClr></a:gs>`).join('');
  return `<a:gradFill rotWithShape="1"><a:gsLst>${gs}</a:gsLst><a:lin ang="${Math.round(g.angle*60000)}" scaled="1"/></a:gradFill>`;
}

function loadDependency(name){
  try{return require(name);}catch(error){
    if(error.code==='MODULE_NOT_FOUND')throw new Error(`Missing dependency ${name}. Run npm install in the skill folder.`);
    throw error;
  }
}

/** 在页面上下文中运行：把当前幻灯片拆解为文本框、形状与图片。不得引用模块作用域变量。 */
async function extractPage({index,width,height,fontMap}){
  const slide=document.querySelectorAll('.viewport > .slide')[index];
  const slideRect=slide.getBoundingClientRect();
  const scale=slideRect.width/width||1;
  const items=[],warnings=[],usedFonts=[];
  const round=(n,d=4)=>Number(n.toFixed(d));
  let snapshotCount=0;
  // P1：用 canvas 测宽判断系统字体是否可用；PPTX 采用浏览器实际渲染的字体，而不是字体栈首项。
  const fontCache=new Map();
  function fontAvailable(face){
    if(fontCache.has(face))return fontCache.get(face);
    const ctx=document.createElement('canvas').getContext('2d');
    const sample='宇苹果演示AaBb123';
    const width=font=>{ctx.font=`40px ${font}`;return ctx.measureText(sample).width;};
    const base=width('"yu-font-probe-ghost", monospace')+width('"yu-font-probe-ghost", serif');
    const quoted=JSON.stringify(face);
    const ok=Math.abs(width(`${quoted}, monospace`)+width(`${quoted}, serif`)-base)>0.5;
    fontCache.set(face,ok);return ok;
  }
  function resolveFont(family){
    const faces=String(family).split(',').map(f=>f.replace(/["']/g,'').trim()).filter(Boolean);
    if(!faces.length)return 'Arial';
    if(!usedFonts.includes(faces[0]))usedFonts.push(faces[0]);
    for(const face of faces){
      if(fontMap&&fontMap[face])return fontMap[face];
      if(!fontMap&&fontAvailable(face))return face;
    }
    if(fontMap)return faces.map(f=>fontMap[f]).find(Boolean)||faces[0];
    return faces[0];
  }
  const INLINE=new Set(['SPAN','STRONG','B','I','EM','SMALL','SUB','SUP','A','S','U','FONT','MARK','ABBR','CODE','TIME','Q','CITE','KBD','SAMP','VAR']);
  const SVG_PROPS=['fill','fill-opacity','fill-rule','stroke','stroke-width','stroke-linecap','stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset','stroke-opacity','opacity','color','font-family','font-size','font-weight','font-style','letter-spacing','text-anchor','dominant-baseline','stop-color','stop-opacity'];
  const num=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:0;};
  function parseColor(str){
    if(!str)return null;str=String(str).trim();
    if(str==='transparent')return{hex:'000000',a:0};
    let m=str.match(/^#([0-9a-f]{3,8})$/i);
    if(m){let h=m[1];if(h.length===3||h.length===4)h=[...h].map(c=>c+c).join('');return{hex:h.slice(0,6).toUpperCase(),a:h.length===8?parseInt(h.slice(6),16)/255:1};}
    m=str.match(/^rgba?\(([^)]+)\)$/i);
    if(m){const p=m[1].split(',').map(s=>parseFloat(s));return{hex:p.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase(),a:p.length>3?p[3]:1};}
    return null;
  }
  function gradientColors(str){return (String(str).match(/#[0-9a-f]{3,8}|rgba?\([^)]*\)/gi)||[]).map(parseColor).filter(c=>c&&c.a>0);}
  function splitTopLevel(str){return String(str).split(/,(?![^()]*\))/).map(s=>s.trim()).filter(Boolean);}
  function parseGradient(str){
    const m=String(str).match(/linear-gradient\(([\s\S]*)\)/i);
    if(!m)return null;
    const parts=splitTopLevel(m[1]);
    let cssDeg=180;
    if(parts.length&&/deg$|^to\s/i.test(parts[0])){
      const dir=parts.shift();
      const deg=dir.match(/(-?[\d.]+)deg/i);
      if(deg)cssDeg=parseFloat(deg[1]);
      else{const d=dir.replace(/^to\s+/i,'').trim();cssDeg=d==='right'?90:d==='left'?270:d==='top'?0:180;}
    }
    const raw=parts.map(part=>{
      const color=parseColor((part.match(/#[0-9a-f]{3,8}|rgba?\([^)]*\)/i)||[])[0]);
      const pos=part.match(/(-?[\d.]+)%/);
      return color?{hex:color.hex,a:color.a,pos:pos?parseFloat(pos[1])/100:null}:null;
    }).filter(Boolean);
    if(raw.length<2)return null;
    raw.forEach((s,i)=>{if(s.pos===null)s.pos=raw.length===1?0:i/(raw.length-1);});
    // CSS 90deg 指向右，OOXML 0° 指向右；OOXML 单位为 1/60000 度。
    const angle=((cssDeg-90)%360+360)%360;
    return{angle,stops:raw};
  }
  function parseShadow(str){
    if(!str||str==='none')return null;
    for(const layer of splitTopLevel(str)){
      if(/inset/i.test(layer))continue;
      const color=parseColor((layer.match(/#[0-9a-f]{3,8}|rgba?\([^)]*\)/i)||[])[0]);
      const values=(layer.replace(/#[0-9a-f]{3,8}|rgba?\([^)]*\)/gi,'').match(/-?[\d.]+px/g)||[]).map(parseFloat);
      if(!color||values.length<2)continue;
      const[dx=0,dy=0,blur=0]=values;
      return{type:'outer',color:color.hex,opacity:color.a,blur:Math.abs(blur)*0.5,
        offset:Math.hypot(dx,dy)*0.5,angle:(Math.atan2(dy,dx)*180/Math.PI+360)%360};
    }
    return null;
  }
  function rectOf(el){const r=el.getBoundingClientRect();return{x:(r.left-slideRect.left)/scale,y:(r.top-slideRect.top)/scale,w:r.width/scale,h:r.height/scale};}
  function contentRectOf(el){
    const cs=getComputedStyle(el),r=rectOf(el);
    const left=num(cs.borderLeftWidth)+num(cs.paddingLeft),top=num(cs.borderTopWidth)+num(cs.paddingTop);
    const right=num(cs.borderRightWidth)+num(cs.paddingRight),bottom=num(cs.borderBottomWidth)+num(cs.paddingBottom);
    return{x:r.x+left,y:r.y+top,w:Math.max(1,r.w-left-right),h:Math.max(1,r.h-top-bottom)};
  }
  function visible(el){
    const cs=getComputedStyle(el),r=el.getBoundingClientRect();
    return cs.display!=='none'&&cs.visibility!=='hidden'&&parseFloat(cs.opacity)!==0&&r.width>0&&r.height>0;
  }
  function pseudoVisual(el){
    for(const pseudo of ['::before','::after']){
      const cs=getComputedStyle(el,pseudo);
      if(!cs||!cs.content||cs.content==='none'||cs.content==='normal')continue;
      const bg=parseColor(cs.backgroundColor);
      if((bg&&bg.a>0)||(cs.backgroundImage&&cs.backgroundImage!=='none'))return true;
      if(['Top','Right','Bottom','Left'].some(s=>num(cs['border'+s+'Width'])>0))return true;
    }
    return false;
  }
  function radiusPx(v,ref){return String(v).includes('%')?num(v)*ref/100:num(v);}
  function addShapes(el){
    const cs=getComputedStyle(el),r=rectOf(el);
    let bg=parseColor(cs.backgroundColor),gradient=null;
    if(cs.backgroundImage.includes('gradient')&&!cs.backgroundClip.includes('text')){
      gradient=parseGradient(cs.backgroundImage);
      const stops=gradientColors(cs.backgroundImage);
      if(stops.length)bg=stops[Math.floor(stops.length/2)];
    }
    const radius=Math.max(radiusPx(cs.borderTopLeftRadius,r.w),radiusPx(cs.borderTopRightRadius,r.w),radiusPx(cs.borderBottomLeftRadius,r.w),radiusPx(cs.borderBottomRightRadius,r.w));
    const borders=['Top','Right','Bottom','Left'].map(side=>({side,w:num(cs['border'+side+'Width']),c:parseColor(cs['border'+side+'Color'])})).filter(b=>b.w>0&&b.c&&b.c.a>0);
    const uniform=borders.length===4&&borders.every(b=>Math.abs(b.w-borders[0].w)<0.01&&b.c.hex===borders[0].c.hex);
    const hasBg=bg&&bg.a>0;
    if(!hasBg&&!borders.length)return;
    if(hasBg||uniform){
      const circle=radius>=Math.min(r.w,r.h)/2-1&&Math.abs(r.w-r.h)<2;
      const shape=circle?'ellipse':(radius>0?'roundRect':'rect');
      const item={kind:'shape',shape,...r,fill:hasBg?{color:bg.hex,transparency:round((1-bg.a)*100,1)}:{color:'FFFFFF',transparency:100}};
      if(uniform)item.line={color:borders[0].c.hex,width:pt(borders[0].w)};
      if(shape==='roundRect')item.rectRadius=Math.min(radius,Math.min(r.w,r.h)/2);
      if(gradient)item.gradient=gradient;
      const shadow=parseShadow(cs.boxShadow);
      if(shadow)item.shadow=shadow;
      items.push(item);
      return;
    }
    for(const b of borders){
      const thin={kind:'shape',shape:'rect',fill:{color:b.c.hex,transparency:round((1-b.c.a)*100,1)},x:r.x,y:r.y,w:r.w,h:r.h};
      if(b.side==='Top'){thin.h=b.w;}
      if(b.side==='Bottom'){thin.y=r.y+r.h-b.w;thin.h=b.w;}
      if(b.side==='Left'){thin.w=b.w;}
      if(b.side==='Right'){thin.x=r.x+r.w-b.w;thin.w=b.w;}
      items.push(thin);
    }
  }
  function pt(v){return v*0.5;}
  function directText(el){
    for(const n of el.childNodes){
      if(n.nodeType===3&&n.textContent.trim())return true;
      if(n.nodeType===1&&n.tagName==='BR')return true;
    }
    return false;
  }
  function styleOf(el){
    const cs=getComputedStyle(el);
    let color=parseColor(cs.color),gradient=null;
    if((!color||color.a===0)&&cs.backgroundImage.includes('gradient')&&cs.backgroundClip.includes('text')){
      gradient=parseGradient(cs.backgroundImage);
      const stops=gradientColors(cs.backgroundImage);
      if(stops.length)color=stops[Math.floor(stops.length/2)];
    }
    return{fontSize:num(cs.fontSize),fontFace:resolveFont(cs.fontFamily),bold:parseInt(cs.fontWeight,10)>=600||cs.fontWeight==='bold',italic:cs.fontStyle==='italic',color:color?color.hex:'1D1D1F',gradient};
  }
  // 带水平外边距的行内元素（如“本次希望”后留白 30px）独立成框，保留原有间距。
  function mergedInline(el){
    if(!INLINE.has(el.tagName))return false;
    const cs=getComputedStyle(el);
    return cs.display==='inline'&&num(cs.marginLeft)===0&&num(cs.marginRight)===0;
  }
  function collectRuns(el,runs,nodes){
    for(const n of el.childNodes){
      if(n.nodeType===3){
        const text=n.textContent.replace(/\s+/g,' ');
        if(text.trim()){runs.push({...styleOf(el),text});nodes.push(n);}
      }else if(n.nodeType===1){
        if(n.tagName==='BR'){if(runs.length)runs[runs.length-1].breakLine=true;continue;}
        // inline-block 等带独立尺寸的 inline 元素单独成框，保留原有间距。
        if(n.textContent.trim()&&visible(n)&&mergedInline(n))collectRuns(n,runs,nodes);
      }
    }
    return runs;
  }
  function nodeLinePieces(node){
    const range=document.createRange();
    range.selectNodeContents(node);
    const rects=[...range.getClientRects()].filter(r=>r.width&&r.height);
    const text=node.textContent;
    if(rects.length<=1)return[{text,top:rects[0]?rects[0].top:0,bottom:rects[0]?rects[0].bottom:0}];
    // 跨行节点逐字符测量，按行顶跳变切分，保留原始字符。
    const pieces=[];
    for(let i=0;i<text.length;i++){
      range.setStart(node,i);range.setEnd(node,i+1);
      const r=range.getClientRects()[0];
      if(!r||!r.height)continue;
      const last=pieces[pieces.length-1];
      if(!last||Math.abs(r.top-last.top)>2)pieces.push({text:text[i],top:r.top,bottom:r.bottom});
      else{last.text+=text[i];last.bottom=Math.max(last.bottom,r.bottom);}
    }
    return pieces;
  }
  function addText(el){
    const runs=[],nodes=[];
    collectRuns(el,runs,nodes);
    if(!runs.length)return;
    const cs=getComputedStyle(el),cr=contentRectOf(el);
    const rects=[];
    for(const n of nodes){
      const range=document.createRange();range.selectNodeContents(n);
      for(const r of range.getClientRects())if(r.width&&r.height)rects.push(r);
    }
    const flex=cs.display.includes('flex');
    let align=['left','right','center','justify'].includes(cs.textAlign)?cs.textAlign:'left';
    if(flex){if(cs.justifyContent==='center')align='center';else if(cs.justifyContent==='flex-end')align='right';}
    const box={...cr};
    if(rects.length){
      const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top));
      const right=Math.max(...rects.map(r=>r.right)),bottom=Math.max(...rects.map(r=>r.bottom));
      const tb={x:(left-slideRect.left)/scale,y:(top-slideRect.top)/scale,w:(right-left)/scale+1,h:(bottom-top)/scale};
      // 左对齐时直接使用文本的真实包围盒，避开图标等占位兄弟；居中/右对齐保留容器空间。
      if(align==='left'){box.x=tb.x;box.y=tb.y;box.w=tb.w;box.h=tb.h;}
      else{box.y=tb.y;box.h=tb.h;}
    }
    if(flex&&(cs.alignItems==='center'||cs.alignItems==='flex-end')){
      box.y=cr.y;box.h=cr.h;
    }
    // 按浏览器视觉行固化 runs：行间用 breakLine，wrap=false，放映机不再重新断行。
    // <br> 是硬边界；其余用“行中心点是否落在当前行区间内”判定，兼容同行不同字号（如 8 / 12）。
    const lines=[];let forceNewLine=false;
    for(let i=0;i<runs.length;i++){
      const hardBreak=runs[i].breakLine===true;
      for(const piece of nodeLinePieces(nodes[i])){
        const text=piece.text.replace(/\s+/g,' ');
        if(!text.trim())continue;
        let line=lines[lines.length-1];
        const center=(piece.top+piece.bottom)/2;
        const sameLine=!forceNewLine&&line&&center>line.top-2&&center<line.bottom+2;
        if(!sameLine){line={top:piece.top,bottom:piece.bottom,runs:[]};lines.push(line);}
        else{line.top=Math.min(line.top,piece.top);line.bottom=Math.max(line.bottom,piece.bottom);}
        line.runs.push({...runs[i],text,breakLine:false});
        forceNewLine=false;
      }
      if(hardBreak)forceNewLine=true;
    }
    const fixedRuns=[];
    lines.forEach((line,li)=>line.runs.forEach((run,ri)=>{
      run.breakLine=li<lines.length-1&&ri===line.runs.length-1;
      fixedRuns.push(run);
    }));
    const lh=cs.lineHeight;
    const item={kind:'text',...box,runs:fixedRuns,
      align,
      valign:flex&&cs.alignItems==='center'?'middle':flex&&cs.alignItems==='flex-end'?'bottom':'top',
      wrap:false,
      fontSize:fixedRuns[0].fontSize,fontFace:fixedRuns[0].fontFace,
      charSpacing:cs.letterSpacing&&cs.letterSpacing!=='normal'?pt(num(cs.letterSpacing)):0};
    if(lines.length>1){
      const gaps=[];for(let i=1;i<lines.length;i++)gaps.push(lines[i].top-lines[i-1].top);
      gaps.sort((a,b)=>a-b);
      const gap=gaps[Math.floor(gaps.length/2)];
      if(gap>0)item.lineSpacing=pt(gap);
    }else if(lh&&lh!=='normal'){
      if(lh.endsWith('px'))item.lineSpacing=pt(num(lh));
      else if(lh.endsWith('%'))item.lineSpacingMultiple=num(lh)/100;
      else if(Number.isFinite(parseFloat(lh)))item.lineSpacingMultiple=parseFloat(lh);
    }
    items.push(item);
  }
  function hasVisual(el){
    const cs=getComputedStyle(el),bg=parseColor(cs.backgroundColor);
    if((bg&&bg.a>0)||(cs.backgroundImage&&cs.backgroundImage!=='none')||pseudoVisual(el))return true;
    if(['Top','Right','Bottom','Left'].some(s=>num(cs['border'+s+'Width'])>0))return true;
    for(const child of el.children){
      if(child.tagName==='svg'||child.tagName==='IMG')return true;
      if(visible(child)&&hasVisual(child))return true;
    }
    return false;
  }
  function boxExpressible(el){
    const cs=getComputedStyle(el);
    return !(cs.backgroundImage&&cs.backgroundImage!=='none')&&(!cs.clipPath||cs.clipPath==='none')&&(!cs.filter||cs.filter==='none')
      &&(cs.mixBlendMode==='normal')&&(!cs.maskImage||cs.maskImage==='none')&&(cs.transform==='none');
  }
  function snapshot(el){
    const ref=String(snapshotCount++);
    el.setAttribute('data-yu-pptx',ref);
    items.push({kind:'snapshot',...rectOf(el),ref});
  }
  // ---------- P1：原生几何（SVG 图形与伪元素 → 自定义几何 / 预置形状） ----------
  const ARC_K=0.5522847498;
  let currentSvg=null,currentView={sx:1,sy:1};
  function pathToPoints(d,map){
    const tokens=String(d).match(/[MmLlHhVvCcSsQqTtZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
    if(!tokens)return null;
    const pts=[];let cx=0,cy=0,sx=0,sy=0,pcx=0,pcy=0,pqx=0,pqy=0,prev='',i=0,count=0;
    const num1=()=>parseFloat(tokens[i++]);
    const line=(x,y,move)=>{const p=map(x,y);if(move)p.moveTo=true;pts.push(p);count++;};
    const cubic=(x1,y1,x2,y2,x,y)=>{const e=map(x,y),a=map(x1,y1),b=map(x2,y2);e.curve={type:'cubic',x1:a.x,y1:a.y,x2:b.x,y2:b.y};pts.push(e);count+=3;};
    const quad=(x1,y1,x,y)=>{const e=map(x,y),a=map(x1,y1);e.curve={type:'quadratic',x1:a.x,y1:a.y};pts.push(e);count+=2;};
    while(i<tokens.length){
      const cmd=tokens[i++];
      if(!/^[A-Za-z]$/.test(cmd))return null;
      const upper=cmd.toUpperCase(),rel=cmd!==upper;
      const X=v=>rel?v+cx:v,Y=v=>rel?v+cy:v;
      let first=true;
      do{
        if(i>=tokens.length&&upper!=='Z')return null;
        switch(upper){
          case 'M':{const x=X(num1()),y=Y(num1());line(x,y,first);if(first){sx=x;sy=y;}cx=x;cy=y;prev=first?'M':'L';break;}
          case 'L':{const x=X(num1()),y=Y(num1());line(x,y,false);cx=x;cy=y;prev='L';break;}
          case 'H':{cx=X(num1());line(cx,cy,false);prev='L';break;}
          case 'V':{cy=Y(num1());line(cx,cy,false);prev='L';break;}
          case 'C':{const x1=X(num1()),y1=Y(num1()),x2=X(num1()),y2=Y(num1()),x=X(num1()),y=Y(num1());cubic(x1,y1,x2,y2,x,y);pcx=x2;pcy=y2;cx=x;cy=y;prev='C';break;}
          case 'S':{const x2=X(num1()),y2=Y(num1()),x=X(num1()),y=Y(num1());const smooth=prev==='C'||prev==='S';cubic(smooth?2*cx-pcx:cx,smooth?2*cy-pcy:cy,x2,y2,x,y);pcx=x2;pcy=y2;cx=x;cy=y;prev='S';break;}
          case 'Q':{const x1=X(num1()),y1=Y(num1()),x=X(num1()),y=Y(num1());quad(x1,y1,x,y);pqx=x1;pqy=y1;cx=x;cy=y;prev='Q';break;}
          case 'T':{const x=X(num1()),y=Y(num1());const smooth=prev==='Q'||prev==='T';quad(smooth?2*cx-pqx:cx,smooth?2*cy-pqy:cy,x,y);pqx=smooth?2*cx-pqx:cx;pqy=smooth?2*cy-pqy:cy;cx=x;cy=y;prev='T';break;}
          case 'Z':{pts.push({close:true});cx=sx;cy=sy;prev='Z';break;}
          default:return null; // 圆弧等暂不支持的命令 → 整体回退图片
        }
        first=false;
        if(count>4000)return null;
        if(upper==='Z')break;
      }while(i<tokens.length&&!/^[A-Za-z]$/.test(tokens[i]));
    }
    return pts.length?pts:null;
  }
  function roundedRectPoints(x,y,w,h,rr,map){
    const k=ARC_K;
    const [tl,tr,br,bl]=rr.map(([rx,ry])=>[Math.min(rx,w/2),Math.min(ry,h/2)]);
    const pt=(px,py)=>map(x+px,y+py);
    const c=(x1,y1,x2,y2,ex,ey)=>{const e=pt(ex,ey),a=pt(x1,y1),b=pt(x2,y2);return{...e,curve:{type:'cubic',x1:a.x,y1:a.y,x2:b.x,y2:b.y}};};
    return [
      {...pt(tl[0],0),moveTo:true},{...pt(w-tr[0],0)},
      c(w-tr[0]+k*tr[0],0,w,tr[1]-k*tr[1],w,tr[1]),
      {...pt(w,h-br[1])},
      c(w,h-br[1]+k*br[1],w-br[0]+k*br[0],h,w-br[0],h),
      {...pt(bl[0],h)},
      c(bl[0]-k*bl[0],h,0,h-bl[1]+k*bl[1],0,h-bl[1]),
      {...pt(0,tl[1])},
      c(0,tl[1]-k*tl[1],tl[0]-k*tl[0],0,tl[0],0),
      {close:true}
    ];
  }
  function ellipsePoints(cx,cy,rx,ry,map){
    const k=ARC_K;
    const pt=(px,py)=>map(cx+px,cy+py);
    const c=(x1,y1,x2,y2,ex,ey)=>{const e=pt(ex,ey),a=pt(x1,y1),b=pt(x2,y2);return{...e,curve:{type:'cubic',x1:a.x,y1:a.y,x2:b.x,y2:b.y}};};
    return [
      {...pt(rx,0),moveTo:true},
      c(rx,ry*k,rx*k,ry,0,ry),
      c(-rx*k,ry,-rx,ry*k,-rx,0),
      c(-rx,-ry*k,-rx*k,-ry,0,-ry),
      c(rx*k,-ry,rx,-ry*k,rx,0),
      {close:true}
    ];
  }
  function geometryItem(pts,origin,paint){
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(const p of pts){
      if(p.close)continue;
      const xs=[p.x],ys=[p.y];
      if(p.curve){xs.push(p.curve.x1);ys.push(p.curve.y1);if(p.curve.x2!==undefined){xs.push(p.curve.x2);ys.push(p.curve.y2);}}
      minX=Math.min(minX,...xs);minY=Math.min(minY,...ys);maxX=Math.max(maxX,...xs);maxY=Math.max(maxY,...ys);
    }
    if(!Number.isFinite(minX))return null;
    const pad=0.5;
    const x=origin.x+minX-pad,y=origin.y+minY-pad,w=Math.max(maxX-minX+pad*2,1),h=Math.max(maxY-minY+pad*2,1);
    const local=pts.map(p=>{
      if(p.close)return{close:true};
      const q={x:p.x-minX+pad,y:p.y-minY+pad};
      if(p.moveTo)q.moveTo=true;
      if(p.curve){q.curve={type:p.curve.type,x1:p.curve.x1-minX+pad,y1:p.curve.y1-minY+pad};if(p.curve.x2!==undefined){q.curve.x2=p.curve.x2-minX+pad;q.curve.y2=p.curve.y2-minY+pad;}}
      return q;
    });
    return{kind:'shape',shape:'custGeom',x,y,w,h,points:local,...paint};
  }
  function svgGradient(id,box){
    const g=currentSvg.querySelector(`linearGradient[id="${id.replace(/["']/g,'').slice(1)}"]`);
    if(!g)return null;
    const pct=v=>String(v).includes('%')?num(v)/100:num(v);
    const x1=pct(g.getAttribute('x1')||'0'),y1=pct(g.getAttribute('y1')||'0'),x2=pct(g.getAttribute('x2')||'100%'),y2=pct(g.getAttribute('y2')||'0');
    const user=g.getAttribute('gradientUnits')==='userSpaceOnUse';
    const dx=(x2-x1)*(user?currentView.sx:box.w),dy=(y2-y1)*(user?currentView.sy:box.h);
    const stops=[...g.children].filter(s=>s.tagName==='stop').map(s=>{
      const cs=getComputedStyle(s),c=parseColor(cs.stopColor)||parseColor(cs.color)||{hex:'000000',a:1};
      return{hex:c.hex,a:c.a*(cs.stopOpacity?num(cs.stopOpacity):1),pos:Math.max(0,Math.min(1,pct(s.getAttribute('offset')||'0')))};
    });
    if(stops.length<2)return null;
    return{angle:(Math.atan2(dy,dx)*180/Math.PI+360)%360,stops};
  }
  function svgPaint(cs){
    const opacity=num(cs.opacity),fill=parseColor(cs.fill),stroke=parseColor(cs.stroke),strokeWidth=num(cs.strokeWidth),result={};
    if(fill&&fill.a*opacity>0)result.fill={color:fill.hex,transparency:round((1-fill.a*opacity)*100,1)};
    else result.noFill=true;
    result.fillUrl=cs.fill.startsWith('url(')?cs.fill.slice(4,-1):null;
    if(stroke&&stroke.a>0&&strokeWidth>0)result.line={color:stroke.hex,width:pt(strokeWidth),transparency:round((1-stroke.a*opacity)*100,1)};
    result.strokeUrl=cs.stroke.startsWith('url(')?cs.stroke.slice(4,-1):null;
    if(cs.strokeDasharray&&cs.strokeDasharray!=='none'&&result.line)result.line.dashType='dash';
    return result;
  }
  function svgNative(el){
    currentSvg=el;
    if(el.querySelector('use,image,clipPath,mask,filter,pattern,foreignObject,symbol,animate,radialGradient'))return null;
    const vb=el.viewBox&&el.viewBox.baseVal,r=rectOf(el);
    let sx=1,sy=1,ox=0,oy=0;
    if(vb&&vb.width>0&&vb.height>0){
      if((el.getAttribute('preserveAspectRatio')||'').trim()==='none'){sx=r.w/vb.width;sy=r.h/vb.height;}
      else{sx=sy=Math.min(r.w/vb.width,r.h/vb.height);ox=(r.w-vb.width*sx)/2;oy=(r.h-vb.height*sy)/2;}
    }
    currentView={sx,sy};
    const origin={x:r.x,y:r.y},map=(x,y)=>({x:x*sx+ox,y:y*sy+oy});
    const shapes=[],texts=[];
    for(const node of [el,...el.querySelectorAll('*')]){
      const tag=node.tagName.toLowerCase();
      if(['svg','defs','lineargradient','stop','title','desc','metadata','style','g'].includes(tag))continue;
      if(node.getAttribute('transform'))return null;
      const cs=getComputedStyle(node);
      if(cs.display==='none'||cs.visibility==='hidden'||num(cs.opacity)===0)continue;
      if(tag==='text'){
        const text=node.textContent.replace(/\s+/g,' ').trim();
        if(!text)continue;
        const b=rectOf(node),anchor=cs.textAnchor;
        texts.push({kind:'text',...b,wrap:false,valign:'top',fontSize:num(cs.fontSize),fontFace:resolveFont(cs.fontFamily),
          align:anchor==='middle'?'center':anchor==='end'?'right':'left',
          runs:[{text,fontSize:num(cs.fontSize),fontFace:resolveFont(cs.fontFamily),bold:num(cs.fontWeight)>=600,color:(parseColor(cs.fill)||{hex:'000000'}).hex}]});
        continue;
      }
      const a=name=>num(node.getAttribute(name));
      let pts=null;
      if(tag==='path')pts=pathToPoints(node.getAttribute('d')||'',map);
      else if(tag==='rect'){
        const x=a('x'),y=a('y'),w=a('width'),h=a('height'),rx=a('rx')||a('ry'),ry=a('ry')||a('rx');
        pts=rx>0||ry>0?roundedRectPoints(x,y,w,h,[[rx,ry],[rx,ry],[rx,ry],[rx,ry]],map):[{...map(x,y),moveTo:true},map(x+w,y),map(x+w,y+h),map(x,y+h),{close:true}];
      }
      else if(tag==='circle'||tag==='ellipse'){
        const rx=tag==='circle'?a('r'):a('rx'),ry=tag==='circle'?a('r'):a('ry');
        pts=ellipsePoints(a('cx'),a('cy'),rx,ry,map);
      }
      else if(tag==='line')pts=[{...map(a('x1'),a('y1')),moveTo:true},map(a('x2'),a('y2'))];
      else if(tag==='polyline'||tag==='polygon'){
        const nums=(node.getAttribute('points')||'').match(/-?[\d.]+/g);
        if(!nums||nums.length<4)return null;
        pts=[];
        for(let i=0;i+1<nums.length;i+=2)pts.push({...map(parseFloat(nums[i]),parseFloat(nums[i+1])),...(i===0?{moveTo:true}:{})});
        if(tag==='polygon')pts.push({close:true});
      }
      else return null;
      if(!pts)return null;
      const item=geometryItem(pts,origin,{...svgPaint(cs),origin:'svg'});
      if(!item)return null;
      if(item.fillUrl){item.fillGradient=svgGradient(item.fillUrl,item);if(!item.fillGradient)return null;}
      if(item.strokeUrl){const g=svgGradient(item.strokeUrl,item);if(!g)return null;item.line=item.line||{color:g.stops[0].hex,width:pt(num(cs.strokeWidth))};item.lineGradient=g;}
      delete item.fillUrl;delete item.strokeUrl;
      shapes.push(item);
    }
    return{shapes,texts};
  }
  function pseudoShapes(el){
    const list=[],r=rectOf(el),csEl=getComputedStyle(el);
    const padX=r.x+num(csEl.borderLeftWidth),padY=r.y+num(csEl.borderTopWidth);
    for(const pseudo of ['::before','::after']){
      const cs=getComputedStyle(el,pseudo);
      if(!cs.content||cs.content==='none'||cs.content==='normal')continue;
      if(!['absolute','fixed'].includes(cs.position))return null;
      const w=num(cs.width),h=num(cs.height);
      if(!(w>0&&h>0)||cs.backgroundImage!=='none')return null;
      let x=null,y=null;
      if(cs.left!=='auto')x=padX+num(cs.left);else if(cs.right!=='auto')x=padX+el.clientWidth-num(cs.right)-w;
      if(cs.top!=='auto')y=padY+num(cs.top);else if(cs.bottom!=='auto')y=padY+el.clientHeight-num(cs.bottom)-h;
      if(x===null||y===null)return null;
      let rotate=0;
      if(cs.transform&&cs.transform!=='none'){
        const m=cs.transform.match(/matrix\(([^)]+)\)/);
        if(!m)return null;
        const [a,b,c,d,e,f]=m[1].split(',').map(parseFloat);
        if(Math.abs(Math.hypot(a,b)-1)>0.01)return null;
        rotate=(Math.atan2(b,a)*180/Math.PI+360)%360;x+=e;y+=f;
      }
      const bg=parseColor(cs.backgroundColor);
      const sides=['Top','Right','Bottom','Left'].map(side=>({side,w:num(cs['border'+side+'Width']),c:parseColor(cs['border'+side+'Color'])})).filter(b=>b.w>0&&b.c&&b.c.a>0);
      if(!(bg&&bg.a>0)&&!sides.length)return null;
      const radii=['TopLeft','TopRight','BottomRight','BottomLeft'].map(s=>radiusPx(cs['border'+s+'Radius'],Math.min(w,h)));
      const uniformBorder=sides.length===4&&sides.every(b=>Math.abs(b.w-sides[0].w)<0.01&&b.c.hex===sides[0].c.hex);
      const line=uniformBorder?{color:sides[0].c.hex,width:pt(sides[0].w)}:null;
      let item=null;
      if(bg&&bg.a>0){
        const fill={color:bg.hex,transparency:round((1-bg.a)*100,1)};
        if(radii.every(v=>Math.abs(v-radii[0])<0.5)&&radii[0]>=Math.min(w,h)/2-1)item={kind:'shape',shape:'ellipse',x,y,w,h,fill};
        else if(radii.every(v=>v===0))item={kind:'shape',shape:'rect',x,y,w,h,fill};
        else if(radii.every(v=>Math.abs(v-radii[0])<0.5))item={kind:'shape',shape:'roundRect',x,y,w,h,rectRadius:Math.min(radii[0],Math.min(w,h)/2),fill};
        else item=geometryItem(roundedRectPoints(0,0,w,h,radii.map(v=>[v,v]),(px,py)=>({x:px,y:py})),{x,y},{fill});
      }
      if(!uniformBorder&&sides.length){
        const segs=[];
        for(const b of sides){
          const t=b.w;
          if(b.side==='Top')segs.push({x:0,y:t/2,moveTo:true},{x:w,y:t/2});
          if(b.side==='Right')segs.push({x:w-t/2,y:0,moveTo:true},{x:w-t/2,y:h});
          if(b.side==='Bottom')segs.push({x:0,y:h-t/2,moveTo:true},{x:w,y:h-t/2});
          if(b.side==='Left')segs.push({x:t/2,y:0,moveTo:true},{x:t/2,y:h});
        }
        item=geometryItem(segs,{x,y},{noFill:true,line:{color:sides[0].c.hex,width:pt(Math.max(...sides.map(s=>s.w)))}});
      }
      if(!item)continue;
      if(line&&item.shape!=='custGeom')item.line=line;
      if(rotate)item.rotate=round(rotate,2);
      item.origin='pseudo';
      list.push(item);
    }
    return list.length?list:null;
  }
  async function svgImage(el){
    const r=rectOf(el);
    const clone=el.cloneNode(true);
    const src=[el,...el.querySelectorAll('*')],dst=[clone,...clone.querySelectorAll('*')];
    src.forEach((s,i)=>{
      const cs=getComputedStyle(s),d=dst[i];
      for(const p of SVG_PROPS){const v=cs.getPropertyValue(p);if(v)d.setAttribute(p,v);}
      if(cs.display==='none')d.setAttribute('display','none');
      if(cs.visibility==='hidden')d.setAttribute('visibility','hidden');
    });
    clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
    clone.setAttribute('width',String(r.w));clone.setAttribute('height',String(r.h));
    const xml=new XMLSerializer().serializeToString(clone);
    const img=new Image();
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(xml);
    await img.decode();
    const factor=Math.min(4,4096/Math.max(r.w,r.h,1));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(r.w*factor));canvas.height=Math.max(1,Math.round(r.h*factor));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    return{kind:'image',...r,data:canvas.toDataURL('image/png'),source:'svg'};
  }
  async function walk(el){
    if(!visible(el))return;
    if(el.tagName==='svg'){
      // P1：优先转为原生几何；含不支持特性时整体回退高清图片。
      const native=svgNative(el);
      if(native){items.push(...native.shapes,...native.texts);return;}
      try{items.push(await svgImage(el));}catch(error){warnings.push('SVG 栅格化失败：'+error.message);}
      return;
    }
    if(el.tagName==='IMG'){items.push({kind:'image',...rectOf(el),src:el.currentSrc||el.getAttribute('src'),source:'img'});return;}
    if(!(el.innerText||'').trim()){
      // P1：无文本元素优先原生表达——叶子转形状/伪元素几何，可拆容器递归子元素，仅不可表达时整体截图。
      const hasChildren=[...el.children].some(visible);
      const pseudo=hasChildren?null:pseudoShapes(el);
      if(pseudo){addShapes(el);items.push(...pseudo);return;}
      if(!hasChildren){
        if(!pseudoVisual(el))addShapes(el);
        else if(hasVisual(el))snapshot(el);
        return;
      }
      if(boxExpressible(el)){
        addShapes(el);
        for(const child of el.children)await walk(child);
        return;
      }
      if(hasVisual(el))snapshot(el);
      return;
    }
    addShapes(el);
    const ownText=directText(el);
    if(ownText)addText(el);
    for(const child of el.children){
      if(ownText&&mergedInline(child)&&child.textContent.trim())continue;
      await walk(child);
    }
  }
  const bg=parseColor(getComputedStyle(slide).backgroundColor);
  for(const child of slide.children)await walk(child);
  return{background:bg&&bg.a>0?bg.hex:'FFFFFF',items,warnings,fonts:usedFonts.map(face=>({face,available:fontAvailable(face)}))};
}

async function applyGradientPatches(file,JSZip,patches){
  const zip=await JSZip.loadAsync(fs.readFileSync(file));
  const bySlide=new Map();
  for(const patch of patches){
    if(!bySlide.has(patch.slide))bySlide.set(patch.slide,[]);
    bySlide.get(patch.slide).push(patch);
  }
  let applied=0;
  for(const[slideIndex,list]of bySlide){
    const name=`ppt/slides/slide${slideIndex+1}.xml`;
    let xml=await zip.file(name).async('string');
    for(const patch of list){
      const nameIdx=xml.indexOf(`name="${patch.objectName}"`);
      if(nameIdx<0)throw new Error(`Gradient target not found: ${patch.objectName}`);
      const spStart=xml.lastIndexOf('<p:sp>',nameIdx),spEnd=xml.indexOf('</p:sp>',nameIdx);
      let block=xml.slice(spStart,spEnd);
      if(patch.target==='line'){
        const lnStart=block.search(/<a:ln[ >]/),lnEnd=lnStart<0?-1:block.indexOf('</a:ln>',lnStart);
        if(lnStart<0||lnEnd<0)throw new Error(`Gradient line not found: ${patch.objectName}`);
        let ln=block.slice(lnStart,lnEnd);
        if(!ln.includes('<a:solidFill>'))throw new Error(`Gradient line fill not found: ${patch.objectName}`);
        ln=ln.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/,gradFillXml(patch.gradient));
        block=block.slice(0,lnStart)+ln+block.slice(lnEnd);
      }else if(patch.runIndex===undefined){
        if(!block.includes('<a:solidFill>'))throw new Error(`Gradient shape fill not found: ${patch.objectName}`);
        block=block.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/,gradFillXml(patch.gradient));
      }else{
        const runStarts=[...block.matchAll(/<a:r>/g)].map(m=>m.index);
        const runStart=runStarts[patch.runIndex];
        if(runStart===undefined)throw new Error(`Gradient text run not found: ${patch.objectName}#${patch.runIndex}`);
        const runEnd=block.indexOf('</a:r>',runStart);
        let run=block.slice(runStart,runEnd);
        if(!run.includes('<a:solidFill>'))throw new Error(`Gradient run fill not found: ${patch.objectName}#${patch.runIndex}`);
        run=run.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/,gradFillXml(patch.gradient));
        block=block.slice(0,runStart)+run+block.slice(runEnd);
      }
      xml=xml.slice(0,spStart)+block+xml.slice(spEnd);
      applied++;
    }
    zip.file(name,xml);
  }
  fs.writeFileSync(file,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  return applied;
}

async function imageData(src){
  if(!src)throw new Error('Empty image source');
  if(src.startsWith('data:'))return src;
  if(src.startsWith('file:')){
    const file=fileURLToPath(new URL(src));
    const ext=path.extname(file).toLowerCase();
    const mime=ext==='.jpg'||ext==='.jpeg'?'image/jpeg':ext==='.gif'?'image/gif':ext==='.webp'?'image/webp':ext==='.svg'?'image/svg+xml':'image/png';
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  throw new Error(`PPTX export supports local or embedded images only: ${src.slice(0,120)}`);
}

export async function exportPptx(state,opts,{show,version}){
  const mod=loadDependency('pptxgenjs');
  const PptxGenJS=mod.default||mod;
  const JSZip=loadDependency('jszip');
  const models=[];
  const fontMap=opts.fontMap?Object.fromEntries(opts.fontMap.split(',').map(pair=>{
    const [from,to]=pair.split('=').map(s=>s&&s.trim());
    if(!from||!to)throw new Error('--font-map must look like "PingFang SC=Microsoft YaHei"');
    return[from,to];
  })):null;
  for(let i=0;i<state.ids.length;i++){
    await show(state,i);
    const model=await state.page.evaluate(extractPage,{index:i,width:WIDTH,height:HEIGHT,fontMap});
    for(const item of model.items){
      if(item.kind==='snapshot'){
        const locator=state.page.locator('.viewport > .slide').nth(i).locator(`[data-yu-pptx="${item.ref}"]`);
        const buffer=await locator.screenshot();
        item.kind='image';item.data='data:image/png;base64,'+buffer.toString('base64');item.source='snapshot';
      }
    }
    models.push(model);
  }
  await state.page.evaluate(()=>document.querySelectorAll('[data-yu-pptx]').forEach(el=>el.removeAttribute('data-yu-pptx')));

  const pptx=new PptxGenJS();
  pptx.defineLayout({name:'YU_APPLE_16_9',width:WIDTH/PX_PER_IN,height:HEIGHT/PX_PER_IN});
  pptx.layout='YU_APPLE_16_9';
  pptx.author='宇苹果';
  pptx.title=await state.page.title();
  pptx.subject='宇苹果生成的可编辑演示稿';
  let textBoxes=0,nativeShapes=0,rasterImages=0,editableRuns=0,shadowShapes=0,nativeSvgShapes=0,nativePseudoShapes=0;
  const warnings=[],gradientPatches=[];
  // P1：字体预检。首选字体在本机缺失且未映射时提示；放映机仍需具备导出时实际采用的字体。
  const fontReport=new Map();
  for(const model of models)for(const f of model.fonts||[])fontReport.set(f.face,{face:f.face,available:f.available,mapped:(fontMap&&fontMap[f.face])||null});
  for(const f of fontReport.values())if(!f.available&&!f.mapped)warnings.push(`字体在本机不可用，已按字体栈回退：${f.face}`);
  for(const[pageIndex,model]of models.entries()){
    warnings.push(...model.warnings);
    const slide=pptx.addSlide();
    slide.background={color:model.background};
    let shapeIndex=0,textIndex=0;
    for(const item of model.items){
      const box={x:round(inOf(item.x)),y:round(inOf(item.y)),w:round(inOf(item.w)),h:round(inOf(item.h))};
      if(item.kind==='shape'){
        const objectName=`yu-shape-${pageIndex}-${shapeIndex++}`;
        const options={...box,objectName};
        if(item.shape==='custGeom'){
          const local=px=>round(inOf(px));
          options.points=item.points.map(p=>{
            if(p.close)return{close:true};
            const q={x:local(p.x),y:local(p.y)};
            if(p.moveTo)q.moveTo=true;
            if(p.curve){q.curve={type:p.curve.type,x1:local(p.curve.x1),y1:local(p.curve.y1)};if(p.curve.x2!==undefined){q.curve.x2=local(p.curve.x2);q.curve.y2=local(p.curve.y2);}}
            return q;
          });
        }
        options.fill=item.noFill?{type:'none'}:item.fill;
        if(item.line)options.line=item.line;
        if(item.rectRadius)options.rectRadius=round(inOf(item.rectRadius));
        if(item.rotate)options.rotate=item.rotate;
        if(item.shadow){options.shadow=item.shadow;shadowShapes++;}
        if(item.gradient)gradientPatches.push({slide:pageIndex,objectName,gradient:item.gradient});
        if(item.fillGradient)gradientPatches.push({slide:pageIndex,objectName,gradient:item.fillGradient});
        if(item.lineGradient)gradientPatches.push({slide:pageIndex,objectName,target:'line',gradient:item.lineGradient});
        slide.addShape(item.shape,options);
        nativeShapes++;
        if(item.origin==='svg')nativeSvgShapes++;else if(item.origin==='pseudo')nativePseudoShapes++;
      }else if(item.kind==='text'){
        const objectName=`yu-text-${pageIndex}-${textIndex++}`;
        const runs=item.runs.map((run,runIndex)=>{
          if(run.gradient)gradientPatches.push({slide:pageIndex,objectName,runIndex,gradient:run.gradient});
          return{text:run.text,options:{fontSize:round(ptOf(run.fontSize),2),fontFace:run.fontFace,color:run.color,bold:run.bold,italic:run.italic,breakLine:run.breakLine||false}};
        });
        const options={...box,margin:0,valign:item.valign||'top',align:item.align,wrap:false,fit:'none',isTextBox:true,objectName,fontSize:round(ptOf(item.fontSize),2),fontFace:item.fontFace};
        if(item.lineSpacing)options.lineSpacing=round(item.lineSpacing,2);
        if(item.lineSpacingMultiple)options.lineSpacingMultiple=round(item.lineSpacingMultiple,3);
        if(item.charSpacing)options.charSpacing=round(item.charSpacing,2);
        slide.addText(runs,options);
        textBoxes++;editableRuns+=runs.length;
      }else if(item.kind==='image'){
        try{
          const data=item.data||await imageData(item.src);
          slide.addImage({data,...box});
          rasterImages++;
        }catch(error){warnings.push(error.message);}
      }
    }
  }
  fs.mkdirSync(opts.out,{recursive:true});
  const file=path.join(opts.out,'deck.pptx');
  await pptx.writeFile({fileName:file,compression:true});

  const zip=await JSZip.loadAsync(fs.readFileSync(file));
  const slideFiles=Object.keys(zip.files).filter(name=>/^ppt\/slides\/slide\d+\.xml$/.test(name));
  if(slideFiles.length!==state.ids.length)throw new Error(`PPTX slide count mismatch: expected ${state.ids.length}, got ${slideFiles.length}`);
  let xmlTextRuns=0;
  for(const name of slideFiles){const xml=await zip.file(name).async('string');xmlTextRuns+=(xml.match(/<a:t>/g)||[]).length;}
  if(!xmlTextRuns)throw new Error('PPTX contains no editable text runs');
  const gradientsApplied=gradientPatches.length?await applyGradientPatches(file,JSZip,gradientPatches):0;
  if(gradientsApplied){
    const verify=await JSZip.loadAsync(fs.readFileSync(file));
    let gradCount=0;
    for(const name of slideFiles){const xml=await verify.file(name).async('string');gradCount+=(xml.match(/<a:gradFill/g)||[]).length;}
    if(gradCount!==gradientsApplied)throw new Error(`Gradient patch validation failed: expected ${gradientsApplied}, got ${gradCount}`);
  }

  const report={version,pages:state.ids.length,file:'deck.pptx',bytes:fs.statSync(file).size,
    layoutInches:[round(WIDTH/PX_PER_IN),round(HEIGHT/PX_PER_IN)],
    editableTextBoxes:textBoxes,editableTextRuns:editableRuns,nativeShapes,rasterImages,
    gradientPatches:gradientsApplied,
    gradientTextRuns:gradientPatches.filter(p=>p.runIndex!==undefined).length,
    gradientShapes:gradientPatches.filter(p=>p.runIndex===undefined).length,
    shadowShapes,
    nativeSvgShapes,nativePseudoShapes,
    rasterizedSources:models.flatMap(m=>m.items.filter(i=>i.kind==='image').map(i=>i.source)).reduce((acc,s)=>(acc[s]=(acc[s]||0)+1,acc),{}),
    fonts:[...fontReport.values()],fontMap,
    warnings:[...new Set(warnings)],
    note:'Text boxes and simple shapes are native and editable. CSS visual lines are fixed with explicit line breaks (wrap=false), so editing long text in PowerPoint/WPS will not re-wrap automatically. Gradient text/backgrounds/strokes are written as native OOXML gradFill; outer shadows are approximated. SVG graphics without arcs/transforms/clipping and simple CSS pseudo-elements become native custom geometry; unsupported ones fall back to high-resolution images. Fonts follow what the browser actually rendered on this machine; use --font-map when presenting on another machine. Open the file to review layout before presenting.'};
  fs.writeFileSync(path.join(opts.out,'pptx-report.json'),JSON.stringify(report,null,2)+'\n');
  return{...report,file};
}
