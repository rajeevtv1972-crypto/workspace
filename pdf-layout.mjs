// Geometry-only document reconstruction. The original PDF text stays in the browser.
// References: PDF.js page coordinates; Camelot's lattice/stream distinction;
// WordprocessingML gridSpan and vMerge. This is an original browser implementation.
const TOL=2;
const near=(a,b,tol=TOL)=>Math.abs(a-b)<=tol;
const unique=(values,tol=1.5)=>values.filter(Number.isFinite).sort((a,b)=>a-b).reduce((out,x)=>{
 if(!out.length||!near(out.at(-1),x,tol))out.push(x);return out;
},[]);
const contains=(region,g)=>g.centerX>region.x0-.8&&g.centerX<region.x1+.8&&g.centerY>region.y0-.8&&g.centerY<region.y1+.8;
export const regionsOverlap=(a,b)=>Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>2&&Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>2;
function covers(lines,pos,a,b){
 if(!(b>a))return false;
 const spans=lines.filter(l=>near(l.position,pos)&&l.end>=a-TOL&&l.start<=b+TOL)
  .map(l=>[Math.max(a,l.start),Math.min(b,l.end)]).sort((x,y)=>x[0]-y[0]);
 let edge=a;
 for(const [start,end] of spans){if(start>edge+TOL)return false;edge=Math.max(edge,end);if(edge>=b-TOL)return true}
 return edge>=b-TOL;
}
function distinctCellCount(region,items){
 const coords=new Set;
 for(const g of items){
  if(!g.horizontal||!contains(region,g))continue;
  const r=region.rows.findIndex((v,i)=>i>0&&g.centerY>=region.rows[i-1]&&g.centerY<v);
  const c=region.columns.findIndex((v,i)=>i>0&&g.centerX>=region.columns[i-1]&&g.centerX<v);
  if(r>0&&c>0)coords.add((r-1)+":"+(c-1));
 }
 return coords.size;
}
function cellSpans(region,h,v){
 const R=region.rows.length-1,C=region.columns.length-1,N=R*C;
 const parent=Array.from({length:N},(_,i)=>i);
 const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i};
 const join=(a,b)=>{parent[root(b)]=root(a)};
 for(let r=0;r<R;r++)for(let c=0;c<C;c++){
  const i=r*C+c;
  if(c+1<C&&!covers(v,region.columns[c+1],region.rows[r],region.rows[r+1]))join(i,i+1);
  if(r+1<R&&!covers(h,region.rows[r+1],region.columns[c],region.columns[c+1]))join(i,i+C);
 }
 const groups=new Map();
 for(let i=0;i<N;i++){const k=root(i),r=Math.floor(i/C),c=i%C;if(!groups.has(k))groups.set(k,[]);groups.get(k).push([r,c])}
 const map=Array.from({length:R},()=>Array(C));
 for(const group of groups.values()){
  const r0=Math.min(...group.map(x=>x[0])),r1=Math.max(...group.map(x=>x[0]));
  const c0=Math.min(...group.map(x=>x[1])),c1=Math.max(...group.map(x=>x[1]));
  // Word can represent rectangular merges only. Reject ambiguous/nonrectangular grids rather than invent a merge.
  if((r1-r0+1)*(c1-c0+1)!==group.length)return null;
  const cell={r:r0,c:c0,rowSpan:r1-r0+1,colSpan:c1-c0+1};
  for(const [r,c] of group)map[r][c]=cell;
 }
 return map;
}
export function detectRuledTables(horizontal,vertical,items,existing=[]){
 // A conservative full-width top/bottom rule plus continuous outer edges
 // isolates real tables; interior partial rules reveal merged cells.
 const bands=[];
 for(const line of horizontal){
  if(line.end-line.start<45)continue;
  let g=bands.find(x=>near(x.start,line.start,3)&&near(x.end,line.end,3));
  if(!g){g={start:line.start,end:line.end,ys:[]};bands.push(g)}
  g.ys.push(line.position);
 }
 const candidates=[];
 for(const band of bands){
  const ys=unique(band.ys),x0=band.start,x1=band.end;
  if(ys.length<2)continue;
  let start=0;
  for(let end=1;end<=ys.length;end++){
   if(end<ys.length&&covers(vertical,x0,ys[end-1],ys[end])&&covers(vertical,x1,ys[end-1],ys[end]))continue;
   if(end-start>=2){
    const y0=ys[start],y1=ys[end-1];
    if(y1-y0>=13){
     const columns=unique([x0,x1,...vertical.filter(l=>l.position>x0+2&&l.position<x1-2&&Math.min(l.end,y1)-Math.max(l.start,y0)>=7).map(l=>l.position)]);
     const rows=unique([...ys.slice(start,end),...horizontal.filter(l=>l.position>y0+2&&l.position<y1-2&&columns.some(x=>near(x,l.start,3))&&columns.some(x=>near(x,l.end,3))).map(l=>l.position)]);
     if(columns.length>=3&&columns.length<=31&&rows.length>=2&&rows.length<=151&&rows.every((y,i)=>i===0||y-rows[i-1]>=6)&&columns.every((x,i)=>i===0||x-columns[i-1]>=8)){
      const region={x0,x1,y0,y1,columns,rows,kind:"generic"};
      if(!existing.some(r=>regionsOverlap(r,region))&&distinctCellCount(region,items)>=2){
       const cells=cellSpans(region,horizontal,vertical);
       if(cells&&new Set(cells.flat()).size>=2)candidates.push({...region,cells});
      }
     }
    }
   }
   start=end;
  }
 }
 // Prefer the whole outer grid over smaller rectangles inside it.
 candidates.sort((a,b)=>(b.x1-b.x0)*(b.y1-b.y0)-(a.x1-a.x0)*(a.y1-a.y0));
 const out=[];
 for(const r of candidates)if(!out.some(x=>regionsOverlap(r,x)))out.push(r);
 return out.sort((a,b)=>a.y0-b.y0||a.x0-b.x0);
}
function lineCells(line){
 const out=[];
 for(const g of line.sort((a,b)=>a.x-b.x)){
  const prev=out.at(-1),right=g.x+g.width;
  if(prev&&g.x-prev.right<Math.max(12,g.font.size*1.15)){
   prev.right=Math.max(prev.right,right);prev.text+=" "+g.text;prev.items.push(g);
  }else out.push({left:g.x,right,text:g.text,items:[g]});
 }
 return out;
}
const numeric=s=>/^\s*[-+−(]?(?:[₹$€£]\s*)?\d[\d,.]*(?:\s*%|\s*[A-Z]{2,4})?\)?\s*$/.test(s);
export function detectBorderlessTables(items,existing,pageWidth){
 // Require repeated aligned, well separated columns AND numeric rows. A single
 // label/value line, newspaper columns and ordinary prose remain paragraphs.
 const visible=items.filter(g=>g.horizontal&&!existing.some(r=>contains(r,g))).sort((a,b)=>a.centerY-b.centerY||a.x-b.x);
 const lines=[];
 for(const g of visible){
  const prev=lines.at(-1);
  if(prev&&near(prev.y,g.centerY,Math.max(1.8,g.font.size*.24)))prev.items.push(g);
  else lines.push({y:g.centerY,items:[g]});
 }
 const data=lines.map(line=>({...line,cells:lineCells(line.items),top:Math.min(...line.items.map(g=>g.y)),bottom:Math.max(...line.items.map(g=>g.y+g.height))}));
 const out=[];
 const aligned=(a,b)=>a.cells.length===b.cells.length&&a.cells.every((x,i)=>near(x.left,b.cells[i].left,6)||near(x.right,b.cells[i].right,6)||near((x.left+x.right)/2,(b.cells[i].left+b.cells[i].right)/2,5));
 const candidate=line=>line.cells.length>=3&&line.cells.length<=12;
 function add(run){
  if(run.length<3||run.filter(r=>r.cells.some(c=>numeric(c.text))).length<2)return;
  const C=run[0].cells.length;
  const left=Array.from({length:C},(_,i)=>Math.min(...run.map(r=>r.cells[i].left)));
  const right=Array.from({length:C},(_,i)=>Math.max(...run.map(r=>r.cells[i].right)));
  if(left.some((x,i)=>i>0&&x-right[i-1]<8))return;
  const x0=Math.max(0,left[0]-3),x1=Math.min(pageWidth,right[C-1]+4);
  // Borderless columns begin near each source text anchor, not the midpoint of whitespace.
  const columns=[x0,...left.slice(1).map(x=>x-3),x1];
  const rows=[Math.max(0,run[0].top-2),...run.slice(1).map((x,i)=>(run[i].bottom+x.top)/2),run.at(-1).bottom+2];
  if(rows.some((x,i)=>i>0&&x-rows[i-1]<6)||columns.some((x,i)=>i>0&&x-columns[i-1]<8))return;
  const region={x0,x1,y0:rows[0],y1:rows.at(-1),columns,rows,kind:"borderless"};
  if(!existing.some(r=>regionsOverlap(r,region)))out.push(region);
 }
 let run=[];
 for(const line of data){
  if(!candidate(line)){add(run);run=[];continue}
  const prev=run.at(-1);
  if(prev&&(!aligned(prev,line)||line.y-prev.y>Math.max(34,(prev.bottom-prev.top)*2.5))){add(run);run=[]}
  run.push(line);
 }
 add(run);
 return out;
}
export function locateCell(region,g){
 if(!g.horizontal||!contains(region,g))return null;
 const r=region.rows.findIndex((x,i)=>i>0&&g.centerY>=region.rows[i-1]&&g.centerY<x)-1;
 const c=region.columns.findIndex((x,i)=>i>0&&g.centerX>=region.columns[i-1]&&g.centerX<x)-1;
 if(r<0||c<0)return null;
 return region.cells?.[r]?.[c]||{r,c,rowSpan:1,colSpan:1};
}
export function cellAlignment(entries,left,right){
 if(!entries.length)return "left";
 const min=Math.min(...entries.map(x=>x.geometry.x))-left;
 const max=right-Math.max(...entries.map(x=>x.geometry.x+x.geometry.width));
 if(min>5&&max>5&&Math.abs(min-max)<=Math.max(4,(right-left)*.055))return "center";
 if(max<=6&&min>max+5)return "right";
 return "left";
}
