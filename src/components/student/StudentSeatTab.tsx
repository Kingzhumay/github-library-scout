import { useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { PublicSeatMapView } from "@/components/seatmap/PublicSeatMapView";
import { getPublicSeatMap } from "@/lib/seat-map.functions";

/**
 * Step 9.1b — the student's Seat tab: their own branch's public seat map (same cached Worker
 * answer as the entrance QR page; booking comes in 9.2).
 */
export function StudentSeatTab({ branchId }: { branchId: string }) {
  const fn = useServerFn(getPublicSeatMap);
  const load = useCallback((id: string) => fn({ data: { branchId: id } }), [fn]);
  return <PublicSeatMapView branchId={branchId} load={load} />;
}
