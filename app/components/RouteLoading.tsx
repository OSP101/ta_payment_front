import { Skel, SkelRegion } from "./Skeletons";

// Keep the surrounding shell interactive while the next route streams in.
export default function RouteLoading() {
  return (
    <SkelRegion className="space-y-6">
      <Skel className="h-7 w-48 max-w-full" />
      <Skel className="h-4 w-72 max-w-full" />
      <div className="space-y-4 rounded-xl border border-border p-5">
        <Skel className="h-5 w-36" />
        <Skel className="h-4 w-full" />
        <Skel className="h-4 w-5/6" />
        <Skel className="h-4 w-2/3" />
      </div>
    </SkelRegion>
  );
}
