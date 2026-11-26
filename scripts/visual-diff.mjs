#!/usr/bin/env node
/** 宇苹果 视觉差异：比较 HTML 渲染页与办公软件重渲染页的逐像素差异。 */
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const help=`宇苹果 visual-diff ${''}

Usage:
  node scripts/visual-diff.mjs --reference DIR --compare DIR [--out DIR] [--threshold 40]

DIR 中的 PNG 按文件名中的数字排序后逐页配对（如 P01.png 对 幻灯片1.PNG）。
输出每页 MAE（0-255，越小越接近）与差异像素占比，并在 --out 目录生成差异热图。
轻微模糊后再比较，以降低抗锯齿噪声；字体替换造成的系统性差异无法由此消除。
`;

function argsOf(argv){
  if(!argv.length||argv.includes('--help'))return{help:true};
  const opts={threshold:40};
  const names={'--reference':'reference','--compare':'compare','--out':'out','--threshold':'threshold'};
  for(let i=0;i<argv.length;i++){
    if(!names[argv[i]])throw new Error(`Unknown option: ${argv[i]}`);
    if(!argv[i+1]||argv[i+1].startsWith('--'))throw new Error(`Missing value for ${argv[i]}`);
    opts[names[argv[i]]]=argv[++i];
  }
  for(const key of ['reference','compare']){if(!opts[key])throw new Error(`--${key} is required`);opts[key]=path.resolve(opts[key]);}
  opts.out=opts.out?path.resolve(opts.out):null;
  opts.threshold=Number(opts.threshold);
  if(!(opts.threshold>=0&&opts.threshold<=255))throw new Error('--threshold must be 0-255');
  return opts;
}
function pages(dir){
  if(!fs.existsSync(dir))throw new Error(`Directory does not exist: ${dir}`);
  return fs.readdirSync(dir).filter(name=>/\.png$/i.test(name))
    .map(name=>({name,file:path.join(dir,name),page:Number((name.match(/\d+/)||['0'])[0])}))
    .sort((a,b)=>a.page-b.page);
}
async function main(){
  const opts=argsOf(process.argv.slice(2));
  if(opts.help){console.log(help);return;}
  const sharp=require('sharp');
  const refs=pages(opts.reference),cmps=pages(opts.compare);
  if(refs.length!==cmps.length)throw new Error(`Page count mismatch: reference ${refs.length}, compare ${cmps.length}`);
  if(opts.out)fs.mkdirSync(opts.out,{recursive:true});
  const report=[];
  for(let i=0;i<refs.length;i++){
    const load=file=>sharp(file).removeAlpha().resize(1920,1080,{fit:'fill'}).raw().toBuffer();
    const loadSoft=file=>sharp(file).removeAlpha().resize(1920,1080,{fit:'fill'}).blur(1.2).raw().toBuffer();
    const [a,b]=[await loadSoft(refs[i].file),await loadSoft(cmps[i].file)];
    const [ra,rb]=[await load(refs[i].file),await load(cmps[i].file)];
    let sum=0,changed=0;const pixels=a.length/3;
    for(let p=0;p<pixels;p++){
      const d=(Math.abs(a[p*3]-b[p*3])+Math.abs(a[p*3+1]-b[p*3+1])+Math.abs(a[p*3+2]-b[p*3+2]))/3;
      sum+=d;if(d>opts.threshold)changed++;
    }
    const item={page:i+1,reference:refs[i].name,compare:cmps[i].name,mae:Number((sum/pixels).toFixed(3)),changedRatio:Number((changed/pixels).toFixed(5))};
    if(opts.out){
      const heat=Buffer.alloc(ra.length);
      for(let p=0;p<pixels;p++){
        const d=Math.min(255,Math.round((Math.abs(ra[p*3]-rb[p*3])+Math.abs(ra[p*3+1]-rb[p*3+1])+Math.abs(ra[p*3+2]-rb[p*3+2]))/3*2));
        heat[p*3]=Math.round(ra[p*3]*0.35+255*(d/255)*0.65);
        heat[p*3+1]=Math.round(ra[p*3+1]*0.35);
        heat[p*3+2]=Math.round(ra[p*3+2]*0.35);
      }
      await sharp(heat,{raw:{width:1920,height:1080,channels:3}}).png().toFile(path.join(opts.out,`diff-P${String(i+1).padStart(2,'0')}.png`));
    }
    report.push(item);
    console.log(`P${String(i+1).padStart(2,'0')}  MAE ${item.mae.toFixed(2).padStart(7)}  changed ${(item.changedRatio*100).toFixed(2).padStart(6)}%  (${item.reference} vs ${item.compare})`);
  }
  const mean=report.reduce((n,r)=>n+r.mae,0)/report.length;
  console.log(JSON.stringify({pages:report.length,meanMae:Number(mean.toFixed(3)),threshold:opts.threshold}));
}
main().catch(e=>{console.error(`宇苹果: ${e.message}`);process.exitCode=1;});
