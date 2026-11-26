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

function loadDependency(name){
  try{return require(name);}catch(error){
    if(error.code==='MODULE_NOT_FOUND')throw new Error(`Missing dependency ${name}. Run npm install in the skill folder.`);
    throw error;
  }
}

/** 在页面上下文中运行：把当前幻灯片拆解为文本框、形状与图片。不得引用模块作用域变量。 */
async function extractPage({index,width,height}){
  const slide=document.querySelectorAll('.viewport > .slide')[index];
  const slideRect=slide.getBoundingClientRect();
  const scale=slideRect.width/width||1;
  const items=[],warnings=[];
  const round=(n,d=4)=>Number(n.toFixed(d));
  let snapshotCount=0;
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
    let bg=parseColor(cs.backgroundColor);
    if(cs.backgroundImage.includes('gradient')&&!cs.backgroundClip.includes('text')){
      const stops=gradientColors(cs.backgroundImage);
      if(stops.length){bg=stops[Math.floor(stops.length/2)];warnings.push('渐变背景以主色近似：'+el.tagName+'.'+el.className);}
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
      if(shape==='roundRect')item.rectRadius=radius;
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
    let color=parseColor(cs.color);
    if((!color||color.a===0)&&cs.backgroundImage.includes('gradient')&&cs.backgroundClip.includes('text')){
      const stops=gradientColors(cs.backgroundImage);
      if(stops.length){color=stops[Math.floor(stops.length/2)];warnings.push('渐变文字以纯色代替，保持原生可编辑：'+el.tagName+'.'+el.className);}
    }
    return{fontSize:num(cs.fontSize),fontFace:String(cs.fontFamily).split(',')[0].replace(/["']/g,'').trim()||'Arial',bold:parseInt(cs.fontWeight,10)>=600||cs.fontWeight==='bold',italic:cs.fontStyle==='italic',color:color?color.hex:'1D1D1F'};
  }
  function mergedInline(el){return INLINE.has(el.tagName)&&getComputedStyle(el).display==='inline';}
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
    const lines=new Set(rects.map(r=>Math.round(r.top))).size;
    const brCount=el.querySelectorAll('br').length;
    const lh=cs.lineHeight;
    const item={kind:'text',...box,runs,
      align,
      valign:flex&&cs.alignItems==='center'?'middle':flex&&cs.alignItems==='flex-end'?'bottom':'top',
      wrap:lines>brCount+1,
      fontSize:runs[0].fontSize,fontFace:runs[0].fontFace,
      charSpacing:cs.letterSpacing&&cs.letterSpacing!=='normal'?pt(num(cs.letterSpacing)):0};
    if(lh&&lh!=='normal'){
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
  function simpleBox(el){
    if(pseudoVisual(el))return false;
    for(const child of el.children)if(visible(child))return false;
    return true;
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
      try{items.push(await svgImage(el));}catch(error){warnings.push('SVG 栅格化失败：'+error.message);}
      return;
    }
    if(el.tagName==='IMG'){items.push({kind:'image',...rectOf(el),src:el.currentSrc||el.getAttribute('src'),source:'img'});return;}
    if(!(el.innerText||'').trim()){
      if(simpleBox(el))addShapes(el);
      else if(hasVisual(el)){
        const ref=String(snapshotCount++);
        el.setAttribute('data-yu-pptx',ref);
        items.push({kind:'snapshot',...rectOf(el),ref});
      }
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
  return{background:bg&&bg.a>0?bg.hex:'FFFFFF',items,warnings};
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
  for(let i=0;i<state.ids.length;i++){
    await show(state,i);
    const model=await state.page.evaluate(extractPage,{index:i,width:WIDTH,height:HEIGHT});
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
  let textBoxes=0,nativeShapes=0,rasterImages=0,editableRuns=0;
  const warnings=[];
  for(const model of models){
    warnings.push(...model.warnings);
    const slide=pptx.addSlide();
    slide.background={color:model.background};
    for(const item of model.items){
      const box={x:round(inOf(item.x)),y:round(inOf(item.y)),w:round(inOf(item.w)),h:round(inOf(item.h))};
      if(item.kind==='shape'){
        const options={...box,fill:item.fill};
        if(item.line)options.line=item.line;
        if(item.rectRadius)options.rectRadius=round(inOf(item.rectRadius));
        slide.addShape(item.shape,options);
        nativeShapes++;
      }else if(item.kind==='text'){
        const runs=item.runs.map(run=>({text:run.text,options:{fontSize:round(ptOf(run.fontSize),2),fontFace:run.fontFace,color:run.color,bold:run.bold,italic:run.italic,breakLine:run.breakLine||false}}));
        const options={...box,margin:0,valign:item.valign||'top',align:item.align,wrap:item.wrap,fit:'none',isTextBox:true,fontSize:round(ptOf(item.fontSize),2),fontFace:item.fontFace};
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

  const report={version,pages:state.ids.length,file:'deck.pptx',bytes:fs.statSync(file).size,
    layoutInches:[round(WIDTH/PX_PER_IN),round(HEIGHT/PX_PER_IN)],
    editableTextBoxes:textBoxes,editableTextRuns:editableRuns,nativeShapes,rasterImages,
    rasterizedSources:models.flatMap(m=>m.items.filter(i=>i.kind==='image').map(i=>i.source)).reduce((acc,s)=>(acc[s]=(acc[s]||0)+1,acc),{}),
    warnings:[...new Set(warnings)],
    note:'Text boxes and simple shapes are native and editable in PowerPoint/WPS. SVG illustrations, CSS pseudo-element decorations and complex effects are inserted as high-resolution images. Gradient text is approximated with a solid accent color. Open the file to review layout before presenting.'};
  fs.writeFileSync(path.join(opts.out,'pptx-report.json'),JSON.stringify(report,null,2)+'\n');
  return{...report,file};
}
