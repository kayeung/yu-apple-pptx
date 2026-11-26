#!/usr/bin/env node
/** 宇苹果 PPTX 校验：逐页比对 HTML 可见文本与 PPTX 文本，检查页数、16:9 尺寸与可编辑对象。 */
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const require=createRequire(import.meta.url);
const help=`Usage: node scripts/verify-pptx.mjs --input deck.html --pptx deck.pptx

逐页比对 HTML 中可见的文本节点（不含 SVG 内文字与导航）是否出现在 PPTX 对应页；
校验页数与 16:9 页面尺寸（12192000×6858000 EMU）；统计文本框、形状、自定义几何与图片数量。
任何文本缺失都以非零状态退出。SVG 内文字已转为原生文本，不在比对范围内。
`;

function argsOf(argv){
  if(!argv.length||argv.includes('--help'))return{help:true};
  const opts={};const names={'--input':'input','--pptx':'pptx'};
  for(let i=0;i<argv.length;i++){
    if(!names[argv[i]])throw new Error(`Unknown option: ${argv[i]}`);
    if(!argv[i+1]||argv[i+1].startsWith('--'))throw new Error(`Missing value for ${argv[i]}`);
    opts[names[argv[i]]]=path.resolve(argv[++i]);
  }
  for(const key of ['input','pptx'])if(!opts[key])throw new Error(`--${key} is required`);
  for(const key of ['input','pptx'])if(!fs.existsSync(opts[key]))throw new Error(`File does not exist: ${opts[key]}`);
  return opts;
}
const decode=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');

async function main(){
  const opts=argsOf(process.argv.slice(2));
  if(opts.help){console.log(help);return;}
  const {chromium}=require('playwright');
  const JSZip=require('jszip');
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080}});
    await page.goto(pathToFileURL(opts.input).href,{waitUntil:'load'});
    await page.evaluate(async()=>{
      document.body.classList.add('capture');window.yuDeck.fit();
      await Promise.race([document.fonts.ready,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Font loading timed out')),15000))]);
    });
    const count=await page.locator('.viewport > .slide').count();
    const pages=[];
    for(let i=0;i<count;i++){
      await page.evaluate(i=>window.yuDeck.show(i),i);
      pages.push(await page.locator('.viewport > .slide').nth(i).evaluate(slide=>{
        const out=[];
        const walker=document.createTreeWalker(slide,NodeFilter.SHOW_TEXT);
        for(let n=walker.nextNode();n;n=walker.nextNode()){
          if(n.parentElement.closest('svg')||n.parentElement.closest('[data-deck-ui]'))continue;
          const cs=getComputedStyle(n.parentElement);
          if(cs.display==='none'||cs.visibility==='hidden')continue;
          const t=n.textContent.replace(/\s+/g,'');
          if(t)out.push(t);
        }
        return out;
      }));
    }
    const zip=await JSZip.loadAsync(fs.readFileSync(opts.pptx));
    const slideFiles=Object.keys(zip.files).filter(name=>/^ppt\/slides\/slide\d+\.xml$/.test(name));
    if(slideFiles.length!==count)throw new Error(`PPTX slide count mismatch: HTML ${count}, PPTX ${slideFiles.length}`);
    const pres=await zip.file('ppt/presentation.xml').async('string');
    const size=pres.match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/);
    if(!size||size[1]!=='12192000'||size[2]!=='6858000')throw new Error(`Unexpected slide size: ${pres.match(/<p:sldSz[^>]*>/)?.[0]}`);
    const report=[];let missing=0,textBoxes=0,pictures=0,customGeometries=0;
    for(let i=0;i<count;i++){
      const xml=await zip.file(`ppt/slides/slide${i+1}.xml`).async('string');
      const text=[...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(m=>decode(m[1])).join('').replace(/\s+/g,'');
      const miss=pages[i].filter(t=>!text.includes(t));
      missing+=miss.length;
      const boxes=(xml.match(/txBox="1"/g)||[]).length,pics=(xml.match(/<p:pic>/g)||[]).length,custom=(xml.match(/<a:custGeom>/g)||[]).length;
      textBoxes+=boxes;pictures+=pics;customGeometries+=custom;
      report.push({page:i+1,htmlTextNodes:pages[i].length,missing:miss,textBoxes:boxes,pictures:pics,customGeometries:custom});
      console.log(`P${String(i+1).padStart(2,'0')}  text nodes ${String(pages[i].length).padStart(3)}  missing ${miss.length}  text boxes ${boxes}  pictures ${pics}  custom geometry ${custom}`);
    }
    const result={passed:!missing,pages:count,missingTextNodes:missing,textBoxes,pictures,customGeometries,slideSizeEmu:[12192000,6858000],report};
    console.log(JSON.stringify({passed:result.passed,pages:count,missingTextNodes:missing,textBoxes,pictures,customGeometries}));
    if(missing){console.error(JSON.stringify(report.filter(r=>r.missing.length),null,2));process.exitCode=1;}
  }finally{await browser.close();}
}
main().catch(e=>{console.error(`宇苹果: ${e.message}`);process.exitCode=1;});
