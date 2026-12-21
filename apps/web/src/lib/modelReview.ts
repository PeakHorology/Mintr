import type { Manifold, ManifoldToplevel } from "manifold-3d";
import type { MeshData } from "@/lib/editorShapeMesh";
import { meshDataToManifoldMesh } from "@/lib/manifoldMesh";

export type ReviewItem = { id:string; name:string; mesh:MeshData; changed:boolean; through:[number,number][] };
export type ReviewRequest = { items:ReviewItem[]; overlaps:boolean };

// A vertical ray must miss every triangle, with material on each side in plan view.
// This checks the finished result of a cut, independently of the cutter's presence.
export function openColumn(mesh:MeshData, x:number, z:number) {
  let left=false, right=false, front=false, back=false;
  for(const face of mesh.faces) {
    for(let j=0;j<3;j++) {
      const [ax,,az]=mesh.vertices[face[j]], [bx,,bz]=mesh.vertices[face[(j+1)%3]];
      if ((az>z)!==(bz>z)) {
        const hit=ax+(z-az)*(bx-ax)/(bz-az);
        if(hit<x) left=true; else right=true;
      }
      if ((ax>x)!==(bx>x)) {
        const hit=az+(x-ax)*(bz-az)/(bx-ax);
        if(hit<z) back=true; else front=true;
      }
    }
    const [a,b,c]=face.map(i=>mesh.vertices[i]);
    const side=(p:number[],q:number[])=>(q[0]-p[0])*(z-p[2])-(q[2]-p[2])*(x-p[0]);
    const u=side(a,b),v=side(b,c),w=side(c,a);
    if(Math.abs(u+v+w)>1e-10 && (Math.min(u,v,w)>=-1e-10 || Math.max(u,v,w)<=1e-10)) return false;
  }
  return left && right && front && back;
}

export function reviewSolids(runtime:ManifoldToplevel, {items,overlaps}:ReviewRequest) {
  const solids:Manifold[]=[];
  const parts:{id:string; pieces:number; blocked:[number,number][]}[]=[];
  const collisions:{a:string;b:string;volumeMm3:number}[]=[];
  try {
    for(const item of items) {
      let solid:Manifold;
      try {
        solid=new runtime.Manifold(meshDataToManifoldMesh(runtime,item.mesh));
        solids.push(solid);
        if(solid.status()!=="NoError" || !(solid.volume()>0)) throw Error();
      } catch { throw Error("Cannot verify "+item.name+" as a closed solid."); }
      if(item.changed) {
        const pieces=solid.decompose();
        try {
          parts.push({id:item.id,pieces:pieces.filter(s=>s.volume()>0).length,
            blocked:item.through.filter(([x,z])=>!openColumn(item.mesh,x,z))});
        } finally { for(const piece of pieces) piece.delete(); }
      }
    }
    if(overlaps) for(let i=0;i<items.length;i++) for(let j=0;j<i;j++) {
      if(!items[i].changed && !items[j].changed) continue;
      const intersection=solids[i].intersect(solids[j]);
      try {
        if(intersection.status()!=="NoError") throw Error("Could not check the overlap.");
        const volumeMm3=intersection.volume();
        if(volumeMm3>1e-6) collisions.push({a:items[i].id,b:items[j].id,volumeMm3});
      } finally { intersection.delete(); }
    }
    return {parts,collisions};
  } finally { for(const s of solids) s.delete(); }
}
export type ReviewResult=ReturnType<typeof reviewSolids>;
