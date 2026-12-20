// Run from the Dapple checkout. Only the paint of a hidden region may differ.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

async function decode(path) {
  return sharp(path).toColourspace("srgb").ensureAlpha().raw().toBuffer({resolveWithObject:true});
}

export async function compareCoverage(first, second, {threshold=0, crops}={}) {
  if (!Number.isInteger(threshold) || threshold<0 || threshold>254) throw Error("Threshold must be 0–254");
  const [a,b] = await Promise.all([decode(first),decode(second)]);
  const {width,height} = a.info;
  if (width!==b.info.width || height!==b.info.height) throw Error("Different frame sizes");
  return (crops ?? [[0,0,width,height]]).map(rect=>{
    const [x,y,w,h] = rect;
    if (rect.length!==4 || !rect.every(Number.isInteger) || x<0 || y<0 || w<1 || h<1 ||
        x+w>width || y+h>height) throw Error("Invalid crop "+rect);
    let count=0, peak=0, left=width, top=height, right=-1, bottom=-1;
    for(let j=y;j<y+h;j++) for(let i=x;i<x+w;i++){
      const k=(j*width+i)*4;
      const aa=a.data[k+3], ba=b.data[k+3];
      let delta=Math.abs(aa-ba);
      for(let c=k;c<k+3;c++) delta=Math.max(delta,Math.abs(a.data[c]*aa-b.data[c]*ba)/255);
      peak=Math.max(peak,delta);
      if(delta<=threshold) continue;
      count++;
      left=Math.min(left,i);
      top=Math.min(top,j);
      right=Math.max(right,i);
      bottom=Math.max(bottom,j);
    }
    return {count,peak,bounds:count?[left,top,right,bottom]:null};
  });
}

function frames(path) {
  return statSync(path).isDirectory()
    ? readdirSync(path).filter(name=>/^(tick|input)-.*\.png$/.test(name)).sort()
    : [""];
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const [a,b,...args]=process.argv.slice(2);
  if(!a||!b) throw Error("Use two PNGs or two capture directories [--crop x,y,w,h] [--threshold n]");
  const options={};
  while(args.length){
    const key=args.shift(), value=args.shift();
    if(key==="--crop" && value) options.crops=[value.split(",").map(Number)];
    else if(key==="--threshold" && value) options.threshold=Number(value);
    else throw Error("Invalid option "+key);
  }
  const names=frames(a);
  if(!names.length || JSON.stringify(names)!==JSON.stringify(frames(b))) throw Error("Empty or mismatched captures");
  let failed=0, worst;
  for(const name of names){
    const [result]=await compareCoverage(join(a,name),join(b,name),options);
    if(result.count) failed++;
    if(!worst || result.count>worst.count) worst={name,...result};
  }
  console.log({frames:names.length,failed,worst});
  if(failed) process.exitCode=1;
}
