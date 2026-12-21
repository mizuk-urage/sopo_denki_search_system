import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const samplePdfRoot = path.resolve(root, "..", "sopo_search_system_test_samples", "data", "pdfs");
globalThis.DOMMatrix ||= class {
  constructor(values = []) {
    [this.a, this.b, this.c, this.d, this.e, this.f] = [values[0] ?? 1, values[1] ?? 0, values[2] ?? 0, values[3] ?? 1, values[4] ?? 0, values[5] ?? 0];
    this.is2D = true;
  }
  static fromMatrix(matrix) { return new this([matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f]); }
};
globalThis.Path2D ||= class {};
globalThis.ImageData ||= class {};
globalThis.window = {};

await import(pathToFileURL(path.join(root, "pdf-import.js")));
const { extractPowerSheet, splitPowerColumns } = await globalThis.window.FestivalPdfImportReady;

const {readBoxes}=await window.FestivalPdfImportReady;
const mockPage={getViewport:()=>({scale:1,width:1000,height:1000,transform:[1,0,0,-1,0,1000]})};
const item=(str,x,y)=>({str,width:str.length*10,transform:[10,0,0,10,x,1000-y]});
const field={id:"extra_test",anchor:"企画名",dx:-15,dy:8,x:0,y:0,w:110,h:35};
const checkBox=(dx,dy,more={})=>readBoxes(mockPage,{items:[
  item("企 画",100+dx,100+dy),item("名",130+dx,100+dy),
  item("一行目",100+dx,130+dy),item("二行目",100+dx,165+dy),item("場所",100+dx,200+dy)
]},{fields:[{...field,...more}],follow:true});
assert.equal(checkBox(0,0).values.extra_test,"一行目");
assert.equal(checkBox(240,75).values.extra_test,"一行目");
assert.equal(checkBox(90,160,{bottomAnchor:"場所",bottomGap:-10}).values.extra_test,"一行目 二行目");
assert.equal(checkBox(0,0,{anchor:"なし"}).values.extra_test,"");
assert.ok(checkBox(0,0,{bottomAnchor:"未検出",bottomGap:0}).offsets.extra_test.error);

for(const id of ["place","controlRoom"]){
  const box={...field,id,anchor:"企画実施場所",bottomAnchor:"使用許可電力",bottomGap:-15};
  const items=[item("企画実施場所",100,100),item("1E401",100,130),item("1E402",100,165)];
  const read=(extra=[],f=box)=>readBoxes(mockPage,{items:items.concat(extra)},{fields:[f]});
  assert.equal(read().values[id],"1E401 1E402");
  assert.equal(read().offsets[id].h,105);
  assert.equal(read([],{...box,bottomAnchor:undefined}).values[id],"1E401 1E402");
  const bounded=read([item("使用許可電力",100,185),item("300W",100,204)]);
  assert.equal(bounded.values[id],"1E401 1E402");
  assert.equal(bounded.offsets[id].h,62);
  assert.equal(read([],{...box,anchor:"未検出"}).values[id],"");
}
const powerHeading = { x: 40, value: "使用許可電力" };
const split = splitPowerColumns([
  { y: 500, items: [powerHeading, { x: 300, value: "使用系統" }] },
  { y: 470, items: [{ x: 85, value: "1800" }, { x: 325, value: "青 1" }] }
], powerHeading);
assert.deepEqual(split, { approvedPower: "1800", powerDetails: "青 1" }, "power-sheet columns use the usage-system heading as their divider");

await import("../admin-settings.js");
const fixtures = [
  ["indoor", "電力シート_屋内_1エリ.pdf", 22],
  ["outdoor", "電力シート_屋外_1エリ.pdf", 18]
];
if (fixtures.every(([, filename]) => fs.existsSync(path.join(samplePdfRoot, filename)))) {
  for (const [area, filename, expectedCount] of fixtures) {
    const file = new Blob([fs.readFileSync(path.join(samplePdfRoot, filename))]);
    file.name = filename;
    const result = await extractPowerSheet(file);
    const template=structuredClone(Sopo.defaults[area]);
    assert.ok(template.enabled&&template.fields.every(f=>f.anchor));
    const original=structuredClone(template);
    for(const f of original.fields){delete f.anchor;delete f.bottomAnchor}
    const legacy=await extractPowerSheet(file,area,original);
    const boxes=await extractPowerSheet(file,area,template);
    assert.deepEqual(boxes.projects.map(p=>p.projectNumber),result.projects.map(p=>p.projectNumber));
    for(const k of ["projectName","organization","location","tentNumber","controlRoom","approvedPower","powerDetails"]){
      assert.deepEqual(boxes.projects.map(p=>p[k]),legacy.projects.map((p,i)=>k==="approvedPower"&&!p[k]?result.projects[i][k]:p[k]),area+" "+k);
    }
    console.log(area, boxes.projects.length, "box imports", boxes.projects.filter(p=>!p.approvedPower).length,"empty power fields");
    assert.equal(result.projects.length, expectedCount, `${area} project count`);
    assert.ok(result.projects.every(project => project.projectNumber && project.projectName), `${area} records have names and IDs`);
    assert.equal(new Set(result.projects.map(project => project.projectNumber)).size, expectedCount, `${area} project numbers are unique`);
    assert.ok(result.projects.every(project => project.localReferences[0].pageEnd >= project.localReferences[0].pageStart), `${area} page ranges are valid`);
  }
  console.log("PDF import sample checks passed (local fixtures)");
} else {
  console.log("PDF import sample checks skipped (local test sample folder not present)");
}
