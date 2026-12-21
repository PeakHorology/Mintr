import type { CadModifierEdge, CadPlanarFace } from "@/lib/cadModifierTypes";
import type { EdgeQuery } from "@/types/sketchforge";

const rules = ["outsideVertical", "top", "bottom", "topBore", "bottomBore", "parallelX", "parallelY", "parallelZ", "length", "largestUp"] as const;
export function parseEdgeQuery(value: unknown): EdgeQuery {
  const q = value as EdgeQuery;
  if (!q || !rules.includes(q.rule) || !Number.isInteger(q.count) || q.count < 1 ||
      (q.rule === "length" && !(Number.isFinite(q.lengthMm) && q.lengthMm! > 0)) ||
      (q.near && (!["topBore","bottomBore"].includes(q.rule) || q.count !== 1 ||
        !Array.isArray(q.near) || q.near.length !== 2 || q.near.some(n => !Number.isFinite(n) || n < 0 || n > 1)))) {
    throw Error("Choose an edge rule and an exact positive match count. A bore location needs two fractions between 0 and 1.");
  }
  return { rule:q.rule, count:q.count, ...(q.near ? { near:q.near } : {}), ...(q.rule==="length" ? {lengthMm:q.lengthMm} : {}) };
}

function ranges(points: number[]) {
  const min = [Infinity,Infinity,Infinity], max = [-Infinity,-Infinity,-Infinity];
  let length = 0;
  for (let i=0; i<points.length; i+=3) {
    for (let j=0; j<3; j++) {
      min[j] = Math.min(min[j],points[i+j]);
      max[j] = Math.max(max[j],points[i+j]);
    }
    if (i) length += Math.hypot(points[i]-points[i-3],points[i+1]-points[i-2],points[i+2]-points[i-1]);
  }
  return { min, max, length, span:max.map((n,i)=>n-min[i]) };
}

export function largestUpFace(faces: readonly CadPlanarFace[]) {
  const up = faces.filter(f=>f.normal.y > .9999 && f.area > 0).sort((a,b)=>b.area-a.area);
  return up.length && (!up[1] || up[0].area-up[1].area > up[0].area*1e-5) ? up[0] : null;
}

// Apply a geometric description to a freshly prepared body. Never retain numeric edge IDs.
export function resolveEdgeQuery(query: EdgeQuery, all: readonly CadModifierEdge[], selectable: readonly CadModifierEdge[], faces: readonly CadPlanarFace[]) {
  const q = parseEdgeQuery(query);
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
  for (const edge of all) for (let i=0;i<edge.points.length;i++) {
    lo[i%3]=Math.min(lo[i%3],edge.points[i]);
    hi[i%3]=Math.max(hi[i%3],edge.points[i]);
  }
  const span = hi.map((n,i)=>n-lo[i]);
  const eps = Math.max(1e-5, Math.max(...span)*1e-6);
  const close = (a:number,b:number)=>Math.abs(a-b)<=eps;
  const face = q.rule==="largestUp" ? largestUpFace(faces) : null;
  const candidates: { id:number; distance:number }[] = [];
  for (const {id,points} of selectable) {
    if (points.length<6) continue;
    const e=ranges(points);
    const flat = (i:number)=>e.span[i]<=eps;
    const extreme = (i:number)=>close(e.min[i],lo[i]) || close(e.max[i],hi[i]);
    const parallel = (i:number)=>!flat(i) && flat((i+1)%3) && flat((i+2)%3);
    const top=flat(1) && close(e.max[1],hi[1]);
    const bottom=flat(1) && close(e.min[1],lo[1]);
    let distance=0, ok=false;
    switch(q.rule) {
      case "parallelX": ok=parallel(0); break;
      case "parallelY": ok=parallel(1); break;
      case "parallelZ": ok=parallel(2); break;
      case "outsideVertical": ok=parallel(1) && extreme(0) && extreme(2); break;
      case "top": ok=top; break;
      case "bottom": ok=bottom; break;
      case "length": ok=Math.abs(e.length-q.lengthMm!)<=Math.max(eps,0.001); break;
      case "largestUp": {
        if (!face || !flat(1) || !close(e.min[1],face.origin.y)) break;
        const onBoundary=(index:number)=>{
          for(let i=0;i<face.points.length;i+=3) if (close(points[index],face.points[i]) &&
            close(points[index+1],face.points[i+1]) && close(points[index+2],face.points[i+2])) return true;
          return false;
        };
        ok=onBoundary(0) && onBoundary(points.length-3);
        break;
      }
      case "topBore":
      case "bottomBore": {
        if (!(q.rule==="topBore" ? top : bottom) || points.length<18 || extreme(0) || extreme(2)) break;
        // Only complete inner circular rims. Split arcs and outside edges need explicit selection.
        const x=(e.max[0]+e.min[0])/2, z=(e.max[2]+e.min[2])/2;
        const r=e.span[0]/2;
        if (r<=eps || Math.abs(e.span[2]-2*r)>r*.015 || Math.abs(e.length-2*Math.PI*r)>r*.09) break;
        if (!close(points[0],points.at(-3)!) || !close(points[2],points.at(-1)!)) break;
        // A boss also has a circular edge. Require an outer face boundary
        // enclosing this center at the same level and extending past the rim.
        const supported=faces.some(f=>{
          if((top ? f.normal.y : -f.normal.y)<.9999 || !close(f.origin.y,e.min[1])) return false;
          let inside=false, outer=false;
          for(let i=0,j=f.points.length-3;i<f.points.length;j=i,i+=3) {
            const ax=f.points[i],az=f.points[i+2],bx=f.points[j],bz=f.points[j+2];
            if(Math.hypot(ax-x,az-z)>r*1.02) outer=true;
            if((az>z)!==(bz>z) && x<ax+(z-az)*(bx-ax)/(bz-az)) inside=!inside;
          }
          return inside && outer;
        });
        if(!supported) break;
        ok=true;
        for (let j=0;j<points.length;j+=3) if (Math.abs(Math.hypot(points[j]-x,points[j+2]-z)-r)>r*.015) {ok=false;break;}
        if (q.near) distance=Math.hypot((x-lo[0])/span[0]-q.near[0],(z-lo[2])/span[2]-q.near[1]);
        break;
      }
    }
    if(ok) candidates.push({id,distance});
  }
  if (q.near) {
    candidates.sort((a,b)=>a.distance-b.distance);
    if (!candidates.length || candidates[0].distance>.05 || (candidates[1] && candidates[1].distance-candidates[0].distance<.001)) return null;
    return [candidates[0].id];
  }
  return candidates.length===q.count ? candidates.map(c=>c.id) : null;
}
