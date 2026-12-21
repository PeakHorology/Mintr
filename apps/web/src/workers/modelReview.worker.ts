import { getManifoldRuntime } from "@/lib/manifoldRuntime";
import { reviewSolids, type ReviewRequest } from "@/lib/modelReview";

self.onmessage=async (e:MessageEvent<ReviewRequest>)=>{
  try { self.postMessage({result:reviewSolids(await getManifoldRuntime(),e.data)}); }
  catch(error) { self.postMessage({error:error instanceof Error ? error.message : "Draft review failed."}); }
};
