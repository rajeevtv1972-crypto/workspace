import test from "node:test";
import assert from "node:assert/strict";
import {detectRuledTables,detectBorderlessTables,locateCell,cellAlignment} from "../pdf-layout.mjs";
const h=(position,start,end)=>({position,start,end}),v=h;
const item=(x,y,text,width=20)=>({x,y,width,height:10,centerX:x+width/2,centerY:y+5,text,horizontal:true,visible:true,font:{size:10}});
test("generic table reconstructs horizontal and vertical merges from actual missing rules",()=>{
 const H=[h(10,20,250),h(40,20,250),h(70,100,250),h(100,20,250),h(130,20,250)];
 const V=[v(20,10,130),v(100,40,130),v(175,40,130),v(250,10,130)];
 const tables=detectRuledTables(H,V,[item(80,18,"Header"),item(22,45,"Group"),item(110,45,"12"),item(188,75,"3"),item(24,110,"Row")]);
 assert.equal(tables.length,1);
 const r=tables[0];assert.deepEqual(r.rows,[10,40,70,100,130]);assert.deepEqual(r.columns,[20,100,175,250]);
 assert.equal(r.cells[0][0].colSpan,3);assert.equal(r.cells[1][0].rowSpan,2);
 assert.deepEqual(locateCell(r,item(26,77,"Group")),r.cells[1][0]);
 assert.equal(r.cells[3][1].rowSpan,1);
});
test("separated ruled tables remain separate; ordinary isolated lines are not tables",()=>{
 const H=[h(10,20,250),h(40,20,250),h(70,20,250),h(100,20,250),h(130,20,250),h(160,20,250)];
 const V=[v(20,10,70),v(100,10,70),v(250,10,70),v(20,100,160),v(100,100,160),v(250,100,160)];
 const items=[item(30,16,"A"),item(110,46,"B"),item(35,108,"C"),item(110,139,"D")];
 assert.equal(detectRuledTables(H,V,items).length,2);
 assert.equal(detectRuledTables(H,[],items).length,0);
});
test("borderless repeating tabular numeric alignment becomes editable, prose does not",()=>{
 const items=[];
 for(let r=0;r<4;r++){
  const y=10+r*20;items.push(item(20,y,r?"Item "+r:"Product",40),item(115,y,r?""+r:"Units",20),item(180,y,r?"12.50":"Amount",30));
 }
 const tables=detectBorderlessTables(items,[],300);
 assert.equal(tables.length,1);assert.equal(tables[0].kind,"borderless");
 assert.equal(tables[0].columns.length,4);assert.equal(tables[0].rows.length,5);
 const prose=[item(10,10,"Word",100),item(160,10,"More words",100),item(10,30,"More text",100),item(160,30,"And text",100),item(10,50,"No numeric pattern",100),item(160,50,"No rules",100)];
 assert.equal(detectBorderlessTables(prose,[],300).length,0);
 assert.equal(cellAlignment([{geometry:{x:175,width:20}}],100,200),"right");
});
