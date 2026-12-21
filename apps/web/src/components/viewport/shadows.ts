import * as THREE from "three";
import type { DragState, ThreeState } from "@/components/viewport/viewportTypes";

/** Force shadow maps to regenerate so contact/WebGL shadows track live drag previews. */
export function markShadowsDirty(state: ThreeState) {
  state.renderer.shadowMap.needsUpdate = true;
  state.keyLight.shadow.needsUpdate = true;
}

/** Marks the shadows for redrawing when a part that casts one has come, gone, moved or changed. */
export function markShadowsDirtyIfChanged(state: ThreeState) {
  const casters: string[] = [];
  state.shapeLayer.traverseVisible((child) => {
    if (!(child instanceof THREE.Mesh) || !child.castShadow) return;
    child.updateWorldMatrix(true, false);
    casters.push(`${child.uuid}:${child.geometry.uuid}:${child.matrixWorld.elements.join(",")}`);
  });
  const now = casters.join("|");
  if (now === state.shadowCasters) return;
  state.shadowCasters = now;
  markShadowsDirty(state);
}

export function hideDragShadows(drag: DragState) {
  if (drag.shadowsHidden) return;
  const casters: THREE.Mesh[] = [];
  drag.items.forEach((item) => {
    item.visual?.traverse((child) => {
      if (child instanceof THREE.Mesh && child.castShadow) {
        child.castShadow = false;
        casters.push(child);
      }
    });
  });
  drag.shadowCasters = casters;
  drag.shadowsHidden = true;
}

export function restoreDragShadows(state: ThreeState | null, drag: DragState) {
  drag.shadowCasters?.forEach((mesh) => {
    mesh.castShadow = true;
  });
  drag.shadowCasters = undefined;
  drag.shadowsHidden = false;
  if (state) markShadowsDirty(state);
}
