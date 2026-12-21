import { createValuesController } from "@/lib/valuesController";
import {reviewSolids} from "@/lib/modelReview";
import {resolveEdgeQuery} from "@/lib/edgeQuery";
import {edgesForStep} from "@/lib/featureReplay";
import {draftCamera,draftFaces} from "@/lib/renderDraft";
import {Box3,Vector3} from "three";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import type {ManifoldToplevel} from "manifold-3d";
import { kernelEngines, meshVolume, type KernelClient } from "../helpers/kernelRebuildEngine";
import { hasNativeKernelExe, spawnNativeKernelClient } from "../helpers/nativeKernelChild";
import { hasWasmKernel, startWasmKernel } from "../helpers/wasmKernel";
import { withPartFeature, hollowPartFeature } from "@/lib/partFeatures";
import { addLinearDimension } from "@/lib/sketch";
import { shapeFromSketchProfile } from "@/lib/sketchProfileShape";
import { measureWorkplaneShape } from "@/lib/shapeMeasure";
import { describe, expect, it } from "vitest";
import { createModelDrafts } from "@/lib/modelDrafts";
import { editorRebuildEngine, rebuildBody } from "@/lib/parametricRebuild";
import { buildPeakcadDocument, parsePeakcadDocument, serializePeakcadDocument, packPeakcadText, unpackPeakcadText } from "@/lib/peakcadDocument";
import { modelActionNeedsConsent } from "@/lib/modelBridge";
import { sceneShape } from "@/lib/shapeCatalog";
import type { WorkplaneShape } from "@/types/sketchforge";

const links = (o: Record<string,string | null>) => Object.entries(o).map(([key,expression]) => ({ kind:"setting", key, expression }));
const plate = {
  name:"Mounting plate", combine:"group",
  values:[{name:"wide",expression:"100",min:40,max:200},{name:"thick",expression:"6"},{name:"bore",expression:"5"}],
  parts:[
    { asset:"plate",name:"Base",links:links({Width:"wide",Length:"50",Height:"thick","Corner radius":"3"}) },
    ...[-1,1].flatMap(x => [-1,1].map(z => ({
      name:"Bore "+x+" "+z,asset:"cylinder",hole:true,
      links:links({Width:"bore",Length:"bore",Height:"thick","Offset right":"(wide / 2 - 10) * "+x,"Offset forward":String(15*z)})
    })))
  ]
};
function setup(initial: WorkplaneShape[] = [], engine = editorRebuildEngine(null)) {
  const run = createModelDrafts();
  const state = { parts: initial, commits:0, unit:1, project:"a", pro:true, busy:false };
  const host = {
    shapes:()=>state.parts,unitMm:()=>state.unit,toolBusy:()=>state.busy,project:()=>state.project,
    pro:()=>state.pro,laser:()=>false,engine:()=>engine,
    commitShapes:(parts:WorkplaneShape[])=>{state.parts=parts;state.commits++;}
  };
  const call = (name:string,params:Record<string,unknown>={},owner="test")=>run(name,params,host,owner);
  async function draft(bodies:unknown[]) {
    const { revision }=await call("inspect_model");
    const { token }=await call("draft_model",{revision,bodies});
    return {token};
  }
  return {state,call,draft,run,host};
}
const block = { name:"Block", parts:[{asset:"box",name:"Block",links:links({Width:"25.4mm"})}] };
const box = ()=>sceneShape({kind:"box",name:"A",id:"a",color:"#ffeeff",width:20,depth:10,height:4});
describe("editable model drafts",()=>{
  it("reopens the four bores and resizes them with the normal rebuild engine without an assistant",async()=>{
    const {state,call,draft}=setup();
    const token=await draft([plate]);
    expect(state.parts).toHaveLength(0);
    await call("apply_model_draft",token);
    const doc=buildPeakcadDocument({project:{id:"a",name:"Plate",accent:"gold",createdAt:1,updatedAt:2,shapes:1},shapes:state.parts});
    const packed=await packPeakcadText(serializePeakcadDocument(doc));
    const [saved]=parsePeakcadDocument(await unpackPeakcadText(packed)).shapes;
    const checkVolume = async (p:WorkplaneShape,width:number,height:number,bore:number) => {
      const expected = (width*50-(4-Math.PI)*3**2-Math.PI*bore**2)*height;
      const measured = await measureWorkplaneShape(p);
      expect(measured?.volume).toBeGreaterThan(0);
      expect(Math.abs(measured!.volume-expected)/expected).toBeLessThan(.002);
    };
    await checkVolume(saved,100,6,5);
    expect(saved.groupedShapes?.filter(p=>p.hole)).toHaveLength(4);
    expect(saved.groupedShapes?.[0].generated).toMatchObject({form:"plate",cornerRadius:3});
    expect(saved.groupedShapes?.[1].x).toBeCloseTo(-40);
    const changed={...saved,values:saved.values!.map((v,i)=>({...v,expression:["140","12","6"][i]}))};
    const result=await rebuildBody(changed,undefined,editorRebuildEngine(null),{live:saved});
    if(result.status!=="rebuilt") throw Error(result.status);
    expect(result.problems).toEqual([]);
    await checkVolume(result.body,140,12,6);
    expect(result.body.width).toBeCloseTo(140);
    expect(result.body.height).toBeCloseTo(12);
    expect(result.body.groupedShapes).toHaveLength(5);
    for(const p of result.body.groupedShapes!.slice(1)){
      expect(Math.abs(p.x)).toBeCloseTo(60);
      expect(Math.abs(p.z)).toBeCloseTo(15);
      expect(p.width).toBeCloseTo(6);
      expect(p.height).toBeCloseTo(12);
    }
  });
  it("links existing settings, changes nested values and releases links",async()=>{
    const {state,call,draft}=setup([box()]);
    await call("apply_model_draft",await draft([{id:"a",edits:[{id:"a",values:[{name:"wall",expression:"3"}],links:links({Height:"wall*2"})}]},plate]));
    expect(state.commits).toBe(1);
    expect(state.parts[0].height).toBe(6);
    const p=state.parts[1],id=p.id;
    await call("apply_model_draft",await draft([{id,edits:[{id,values:[{name:"wide",expression:"120"}]},{id:p.groupedShapes![1].id,links:links({"Offset forward":"-8"})}]},
      {id:"a",edits:[{id:"a",values:[{name:"wall",expression:null}],links:links({Height:null})}]}]));
    expect(state.parts[0].height).toBe(6);
    expect(state.parts[0].drivenBy).toBeUndefined();
    expect(state.parts[1].groupedShapes![1].z).toBeCloseTo(-8);
    expect(state.parts[1].width).toBeCloseTo(120);
  });
  it("keeps one commit, named Values and workplane units",async()=>{
    const {state,call,draft}=setup();
    state.unit=25.4;
    const token=await draft([block,{name:"Pin",values:[{name:"tall",expression:"2"}],parts:[{name:"Pin",asset:"cylinder",links:links({Height:"tall"})}]}]);
    await expect(call("apply_model_draft",token,"different")).rejects.toThrow();
    await call("apply_model_draft",token);
    expect(state.parts[0].width).toBeCloseTo(25.4);
    expect(state.parts[1].height).toBeCloseTo(50.8);
    await expect(call("apply_model_draft",token)).rejects.toThrow();
    expect(state.commits).toBe(1);
  });
  it("drops stale or discarded drafts",async()=>{
    const {state,call,draft}=setup();
    const token=await draft([block]);
    state.parts=[box()];
    await expect(call("apply_model_draft",token)).rejects.toThrow(/changed/);
    const later=await draft([block]);
    await call("discard_model_draft",later);
    await expect(call("apply_model_draft",later)).rejects.toThrow();
    expect(state.commits).toBe(0);
  });
  it("fails atomically on bad links, out-of-range and circular values",async()=>{
    const {state,draft}=setup([box()]);
    for(const edit of [{links:links({Missing:"2"})},{links:links({Height:"-1"})},{values:[{name:"a",expression:"a+1"}]},{values:[{name:"n",expression:"9",max:5}]}]){
      await expect(draft([block,{id:"a",edits:[{id:"a",...edit}]}])).rejects.toThrow();
    }
    expect(state.commits).toBe(0);
    expect(state.parts).toEqual([box()]);
  });
  it("checks alternate sizes and name paths without changing the accepted model",async()=>{
    const {state,call,draft}=setup();
    await call("apply_model_draft",await draft([{...plate,expectMm:{width:100,depth:50,height:6},
      trials:[{name:"Wide",values:[{name:"wide",expression:"140"}],expectMm:{width:140}}]}]));
    const id=state.parts[0].id;
    expect(state.parts[0].width).toBeCloseTo(100);
    const edit={path:["Base"],links:links({"Corner radius":"2"})};
    await call("apply_model_draft",await draft([{id,edits:[edit]}]));
    expect(state.parts[0].groupedShapes?.[0].generated).toMatchObject({cornerRadius:2});
    await expect(draft([{id,edits:[{...edit,path:["Missing"]}]}])).rejects.toThrow(/ambiguous/);
    await expect(draft([{...plate,trials:[{name:"Bad",values:[{name:"wide",expression:"140"}],expectMm:{width:100}}]}])).rejects.toThrow(/expected/);
    expect(state.commits).toBe(2);
  });
  it("checks finished extents after a lean, with the original editable box intact",async()=>{
    const {state,call,draft}=setup();
    const lean={name:"Post",parts:[{asset:"box",name:"Post",reshape:{leanX:45}}]};
    await expect(draft([{...lean,expectMm:{width:20}}])).rejects.toThrow(/measures/);
    await call("apply_model_draft",await draft([{...lean,expectMm:{width:40}}]));
    expect(state.parts[0].reshape?.leanX).toBe(45);
    expect(state.parts[0].width).toBe(20);
    await expect(draft([{name:"Bad",parts:[{asset:"box",name:"Bad",reshape:{leanX:99}}]}])).rejects.toThrow(/range/);
  });
  it("provides asset discovery, measurement and a human summary and clears pending work",async()=>{
    const {call,draft,run}=setup([box()]);
    expect(await call("inspect_model",{asset:"box"})).toMatchObject({sample:{kind:"box"}});
    expect(await call("inspect_model",{id:"a",measure:true})).toMatchObject({measurements:{body:{volume:800}}});
    const token=await draft([block]);
    expect(run.summary(token.token,"test")).toContain("Add Block");
    run.clear();
    await expect(call("apply_model_draft",token)).rejects.toThrow();
  });
  it("rejects duplicate child names instead of guessing and checks revisions after manual edits",async()=>{
    const {state,draft,call}=setup();
    await call("apply_model_draft",await draft([{name:"pair",combine:"tie",parts:[...block.parts,...block.parts]}]));
    const id=state.parts[0].id;
    await expect(draft([{id,edits:[{path:["Block"],links:links({Height:"8"})}]}])).rejects.toThrow(/ambiguous/);
    const snap=await call("inspect_model");
    state.parts=[{...state.parts[0],x:10}];
    await expect(call("draft_model",{revision:snap.revision,bodies:[block]})).rejects.toThrow(/Inspect/);
  });
  it("exposes actual inspector numbers and re-computes rounded corners after a named edit",async()=>{
    const {state,draft,call}=setup();
    await call("apply_model_draft",await draft([plate]));
    const id=state.parts[0].id;
    expect(await call("inspect_model",{id})).toMatchObject({parts:[{source:"group",children:expect.arrayContaining([
      expect.objectContaining({name:"Base",settings:expect.arrayContaining([expect.objectContaining({label:"Width",value:100,expression:"wide"})])})
    ])}]});
    await call("apply_model_draft",await draft([{id,edits:[{path:["Base"],links:links({"Corner radius":"12"})}]}]));
    const p=state.parts[0];
    expect(p.groupedShapes?.[0].drivenBy?.Width).toBe("wide");
    const expected=(5000-(4-Math.PI)*144-Math.PI*25)*6;
    expect(Math.abs((await measureWorkplaneShape(p))!.volume-expected)).toBeLessThan(10);
  });
  it("keeps consent, Pro, tool and lock checks",async()=>{
    const {state,draft}=setup([{...box(),locked:true}]);
    expect(modelActionNeedsConsent("inspect_model")).toBe(false);
    for(const action of ["draft_model","apply_model_draft","discard_model_draft"]) expect(modelActionNeedsConsent(action)).toBe(true);
    await expect(draft([{id:"a",edits:[]}])).rejects.toThrow(/Unlock/);
    state.busy=true;
    await expect(draft([block])).rejects.toThrow(/tool/);
    state.busy=false;
    state.pro=false;
    await expect(draft([block])).rejects.toThrow(/Pro/);
  });
});
it("links an existing driving sketch dimension and rebuilds its profile", async()=>{
  const ids=["a","b","c"];
  const sketch=shapeFromSketchProfile({
    points:[[-10,-5],[10,-5],[0,12]].map(([x,z],i)=>({id:ids[i],x,z,mode:"corner" as const})),
    segments:ids.map((startId,i)=>({id:"line"+i,startId,endId:ids[(i+1)%3],kind:"line" as const})),images:[],
  },5)!;
  const doc=addLinearDimension(sketch.sketchDoc!,{entityId:"line0",value:20}).doc;
  const {state,call,draft}=setup([{...sketch,sketchDoc:doc}]);
  const changes={path:[],values:[{name:"span",expression:"30"}],links:[{kind:"dimension",key:doc.dimensions[0].id,expression:"span"}]};
  const token=await draft([{id:sketch.id,edits:[changes]}]);
  await call("apply_model_draft",token);
  expect(state.parts[0].sketchDoc?.dimensions[0]).toMatchObject({value:30,expression:"span"});
  expect(state.parts[0].width).toBeCloseTo(30);
});

for (const [name, available, start] of [
  ["desktop",hasNativeKernelExe,async()=>spawnNativeKernelClient()],
  ["browser",hasWasmKernel,startWasmKernel],
] as const) {
  it.skipIf(!available)("keeps an editable Hollow step on the "+name+" engine",async()=>{
    const client:KernelClient & {close?:()=>void}=await start();
    try {
      const engines=kernelEngines(client);
      const replay=engines.replay();
      const cube=sceneShape({id:"cup",kind:"box",name:"Cup",color:"#339782",width:20,depth:20,height:20});
      const settings={thickness:2,openings:["top"] as Array<"top">,corners:"sharp" as const,cornerRadius:0};
      await replay.prepare(cube,12);
      const body=withPartFeature(await replay.hollow(cube,settings),cube,hollowPartFeature("inside",settings,cube));
      const {state,call,draft}=setup([body],engines.rebuild);
      const token=await draft([{id:body.id,edits:[{path:[],values:[{name:"wall",expression:"3"}],links:[{kind:"step",key:"inside",expression:"wall"}]}]}]);
      await call("apply_model_draft",token);
      expect(state.parts[0].features?.[0]).toMatchObject({kind:"hollow",sizeFollows:"wall",thickness:3});
      expect(meshVolume(state.parts[0])).toBeCloseTo(8000-14*14*17,0);
    } finally {client.close?.();}
  },30000);
}

const watch = ["Case","Bezel","Back","Unrelated"].map((name,i)=>({
  name,values:[{name:"diameter",expression:"40",shared:i!==3,max:i===2 ? 46 : 50},{name:"clearance",expression:String(i/10)}],
  parts:[{name,asset:"cylinder",elevation:i*5,links:links({Width:"diameter - clearance * 2",Length:"diameter - clearance * 2",Height:"5"})}]
}));
const resize=(id:string,n:number)=>({id,edits:[{id,values:[{name:"diameter",expression:String(n)}]}]});
it("shares only opted-in sizes across a saved assembly, commits once and rolls back invalid siblings",async()=>{
  const a=setup();
  await a.call("apply_model_draft",await a.draft(watch));
  const doc=buildPeakcadDocument({project:{id:"a",name:"Watch",accent:"gold",createdAt:1,updatedAt:2,shapes:4},shapes:a.state.parts});
  const packed=await packPeakcadText(serializePeakcadDocument(doc));
  const {state,call,draft}=setup(parsePeakcadDocument(await unpackPeakcadText(packed)).shapes);
  const id=state.parts[0].id;
  expect((await call("inspect_model")).projectValues?.[0].members).toHaveLength(3);
  const token=await draft([resize(id,44)]);
  expect(state.parts[0].width).toBe(40);
  await call("apply_model_draft",token);
  expect(state.parts.map(p=>p.width)).toEqual([44,43.8,43.6,39.4]);
  const before=state.parts;
  await expect(draft([resize(id,47)])).rejects.toThrow(/Back/);
  state.parts[1].locked=true;
  await expect(draft([resize(id,42)])).rejects.toThrow(/Unlock/);
  expect(state.parts).toBe(before);
  expect(state.commits).toBe(1);
});

it("reviews the finished solids, catches a blocked cut, and accepts a corrected draft without committing",async()=>{
  const {run,state,host,call}=setup();
  const mod=await import("manifold-3d");
  const runtime=await (mod.default as (cfg:{wasmBinary:Uint8Array})=>Promise<ManifoldToplevel>)({wasmBinary:readFileSync(createRequire(import.meta.url).resolve("manifold-3d/manifold.wasm"))});
  runtime.setup();
  const reviewHost={...host,review:async (req:Parameters<typeof reviewSolids>[1])=>reviewSolids(runtime,req),
    show:(parts:WorkplaneShape[],face:string)=>({face,dataUrl:parts[0].name,bytesApprox:1})};
  const {revision}=await call("inspect_model");
  const check=(bodies:unknown[],overlaps="reject")=>run("draft_model",{revision,bodies,overlaps},reviewHost,"test");
  await expect(check([block,block])).rejects.toThrow(/overlap/);
  await expect(check([{...block,throughMm:[[0,0]]}])).rejects.toThrow(/clear through/);
  await expect(check([{name:"Pair",combine:"tie",parts:[...block.parts,{...block.parts[0],x:60}],singlePiece:true}])).rejects.toThrow(/separate/);
  const ring={name:"Bezel",parts:[{name:"rim",asset:"tube"}],singlePiece:true,throughMm:[[0,0]]};
  const pin={name:"Pin",parts:[{name:"pin",asset:"cylinder",links:links({Width:"2",Length:"2"})}]};
  const plateResult=await check([{...plate,singlePiece:true,throughMm:[[-40,-15],[40,-15],[-40,15],[40,15]]}]);
  expect(plateResult.review?.parts[0]).toMatchObject({pieces:1,blocked:[]});
  const {token,review}=await check([ring,pin]);
  expect(review?.collisions).toEqual([]);
  await expect(run("preview_model_draft",{token,face:"top"},reviewHost,"test")).resolves.toMatchObject({face:"top",dataUrl:"Bezel"});
  await expect(run("preview_model_draft",{token},reviewHost,"other")).rejects.toThrow();
  expect(state.commits).toBe(0);
  state.unit=25.4;
  await expect(run("preview_model_draft",{token},reviewHost,"test")).rejects.toThrow(/changed/);
});

it("frames every corner from all seven angles",()=>{
  const box=new Box3(new Vector3(90,12,-540),new Vector3(235,30,120));
  for(const face of draftFaces) {
    const camera=draftCamera(box,face);
    for(const x of [90,235]) for(const y of [12,30]) for(const z of [-540,120]){
      expect(new Vector3(x,y,z).project(camera).toArray().every(v=>Math.abs(v)<1)).toBe(true);
    }
  }
});

for(const [name,available,start] of [
  ["desktop",hasNativeKernelExe,async()=>spawnNativeKernelClient()],
  ["browser",hasWasmKernel,startWasmKernel]
] as const) it.skipIf(!available)("matches actual edges after resizing with the "+name+" kernel",async()=>{
  const client:KernelClient & {close?:()=>void}=await start();
  try {
    for(const width of [20,42]) {
      const prep=await kernelEngines(client).replay().prepare({...box(),width},12);
      const ids=edgesForStep({id:"roll",kind:"fillet",amount:1,edges:{rule:"picked",fingerprints:[],sharpAngle:12,query:{rule:"outsideVertical",count:4}}},prep);
      expect(ids).toHaveLength(4);
      const result=await kernelEngines(client).replay().edgeTreatment({...box(),width},{kind:"fillet",edgeIds:ids!,amount:1,chamferAngle:45,filletProfile:"round",quality:"standard"});
      expect(meshVolume(result)).toBeLessThan(width * box().depth! * box().height);
      const tube=await kernelEngines(client).replay().prepare({...box(),kind:"tube",width,depth:width,bevel:3},12);
      const bore=resolveEdgeQuery({rule:"topBore",count:1,near:[.5,.5]},tube.edges,tube.edges,tube.planarFaces);
      expect(bore).toHaveLength(1);
      expect(edgesForStep({id:"rim",kind:"chamfer",amount:.5,edges:{rule:"picked",fingerprints:[],sharpAngle:12,query:{rule:"topBore",count:1}}},tube)).toEqual(bore);
      expect(resolveEdgeQuery({rule:"topBore",count:1,near:[.1,.1]},tube.edges,tube.edges,tube.planarFaces)).toBeNull();
      expect(resolveEdgeQuery({rule:"outsideVertical",count:3},prep.edges,prep.edges,prep.planarFaces)).toBeNull();
      expect(resolveEdgeQuery({rule:"largestUp",count:4},prep.edges,prep.edges,prep.planarFaces)).toHaveLength(4);
    }
  } finally {client.close?.();}
},30000);

it("manual Values editing joins the project, resizes linked bodies and detaches independently",async()=>{
  const {host,call,draft,state}=setup();
  await call("apply_model_draft",await draft(watch.slice(0,2)));
  const manual=createValuesController({...host,showShapes:()=>{throw Error("premature");},updateShape:()=>{},notice:()=>{},holdSession:()=>{},report:()=>{},reapplyLegacyEdgeSteps:async()=>{}});
  const change=(i:number,expression:string,shared=true)=>{
    const p=state.parts[i];
    return manual.apply({...p,values:p.values!.map(v=>v.name==="diameter"?{...v,expression,shared}:v)},"Resize");
  };
  expect(await change(1,"42")).toBe("committed");
  expect(state.parts[0].width).toBe(42);
  expect(await change(1,"42",false)).toBe("committed");
  expect(await change(0,"43")).toBe("committed");
  expect(state.parts[1].width).toBe(41.8);
  expect(await change(1,"42")).toBe("committed");
  expect(state.parts[1].width).toBe(42.8);
  expect(state.commits).toBe(5);
});
