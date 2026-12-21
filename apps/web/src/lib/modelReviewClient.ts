import { meshForShape } from "@/lib/editorShapeMesh";
import type { ReviewRequest, ReviewResult } from "@/lib/modelReview";
import type { WorkplaneShape as Part } from "@/types/sketchforge";

export function reviewInWorker(request:ReviewRequest) {
  return new Promise<ReviewResult>((resolve,reject)=>{
    const worker=new Worker(new URL("../workers/modelReview.worker.ts",import.meta.url),{type:"module"});
    const stop=()=>{clearTimeout(timer);worker.terminate();};
    const fail=(reason:string)=>{stop();reject(Error(reason));};
    const timer=setTimeout(()=>fail("Draft review took too long. Check fewer parts."),30000);
    worker.onerror=()=>fail("Couldn't start the solid checks.");
    worker.onmessage=({data})=>{if(data.error) fail(data.error); else {stop();resolve(data.result);}};
    try { worker.postMessage(request); } catch { fail("Could not send these shapes for review."); }
  });
}

export function draftMeshes(parts:Part[]) {
  if(parts.length>32) throw Error("Review up to 32 parts at once.");
  let remaining=250000;
  return parts.map(part=>{
    const check=()=>{throw Error("Review fewer than 250,000 triangles at once.");};
    if((part.importedMesh?.triangleCount ?? 0)>remaining) check();
    const mesh=meshForShape(part);
    remaining-=mesh.faces.length;
    if(remaining<0) check();
    if(!mesh.faces.length) throw Error("No geometry for "+part.name);
    return {id:part.id,name:part.name,mesh};
  });
}
