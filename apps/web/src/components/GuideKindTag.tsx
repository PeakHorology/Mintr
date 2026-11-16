import { LaserIcon, Printer3dIcon } from "@/components/icons";
import { GUIDE_KINDS_LABEL, type GuideKinds } from "@/lib/mintrGuide";

/** The small tag on a tutorial card: 3D model, Laser cut, or both for a guide that switches. */
export function GuideKindTag({ kinds }: { kinds: GuideKinds }) {
  return (
    <span className={`guide-kind-tag guide-kind-tag-${kinds}`}>
      {kinds !== "laser" ? <Printer3dIcon size={12} aria-hidden="true" /> : null}
      {kinds !== "print" ? <LaserIcon size={12} aria-hidden="true" /> : null}
      <span>{GUIDE_KINDS_LABEL[kinds]}</span>
    </span>
  );
}
