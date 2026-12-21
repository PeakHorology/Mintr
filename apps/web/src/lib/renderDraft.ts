import * as THREE from "three";
import { draftMeshes } from "@/lib/modelReviewClient";
import type { WorkplaneShape } from "@/types/sketchforge";

const directions = { angled:[1,.85,1.45], top:[0,1,0], bottom:[0,-1,0], front:[0,0,1], back:[0,0,-1], left:[-1,0,0], right:[1,0,0] };
export const draftFaces=Object.keys(directions);
export function draftCamera(bounds:THREE.Box3, face:string) {
  const center=bounds.getCenter(new THREE.Vector3());
  const radius=bounds.getSize(new THREE.Vector3()).length()/2;
  if(!draftFaces.includes(face) || !Number.isFinite(radius) || radius<=0) throw Error("Check the preview size and angle.");
  const direction=new THREE.Vector3().fromArray(directions[face as keyof typeof directions]).normalize();
  const half=radius*1.08;
  const camera=new THREE.OrthographicCamera(-half,half,half,-half,radius*.01,radius*6);
  if(Math.abs(direction.y)===1) camera.up.set(0,0,-direction.y);
  camera.position.copy(center).addScaledVector(direction,3*radius);
  camera.lookAt(center);
  camera.updateMatrixWorld();
  return camera;
}

// Separate scene so capturing a proposed edit never moves the user's camera or changes selection.
export function renderDraft(parts:WorkplaneShape[],face:string) {
  const items=draftMeshes(parts);
  const scene=new THREE.Scene();
  const renderer=new THREE.WebGLRenderer({antialias:true});
  const cleanup:(THREE.BufferGeometry|THREE.Material)[]=[];
  try {
    renderer.setSize(768,768,false);
    renderer.setClearColor(0xf6f3ed);
    items.forEach(({mesh},i)=>{
      const geo=new THREE.BufferGeometry();
      cleanup.push(geo);
      geo.setAttribute("position",new THREE.Float32BufferAttribute(mesh.vertices.flat(),3));
      geo.setIndex(mesh.faces.flat());
      geo.computeVertexNormals();
      const mat=new THREE.MeshStandardMaterial({color:parts[i].color,roughness:.8,side:THREE.DoubleSide,flatShading:true});
      cleanup.push(mat);
      scene.add(new THREE.Mesh(geo,mat));
      const outline=new THREE.EdgesGeometry(geo,24);
      const ink=new THREE.LineBasicMaterial({color:0x423a32,transparent:true,opacity:.5});
      cleanup.push(outline,ink);
      scene.add(new THREE.LineSegments(outline,ink));
    });
    const camera=draftCamera(new THREE.Box3().setFromObject(scene),face);
    const key=new THREE.DirectionalLight(0xffffff,2);
    key.position.set(-2,4,5);
    scene.add(new THREE.AmbientLight(0xffffff,1.45),key);
    renderer.render(scene,camera);
    const dataUrl=renderer.domElement.toDataURL("image/png");
    if(renderer.getContext().isContextLost() || !dataUrl.startsWith("data:image/png;base64,")) throw Error("Could not render the preview.");
    return {face,dataUrl,bytesApprox:Math.ceil((dataUrl.length-22)*.75)};
  } finally {
    for(const resource of cleanup) resource.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
