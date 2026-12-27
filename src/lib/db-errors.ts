/** A select/update named a column that a not-yet-run migration adds. */
export function isMissingColumn(
  err: { code?: string; message?: string } | null | undefined,
  column: string,
): boolean {
  if (!err) return false;
  const msg = err.message ?? "";
  return (err.code === "42703" || err.code === "PGRST204") && msg.includes(column);
}

/** RPC not created yet (migration not run). */
export function isMissingFunction(err: { code?: string; message?: string } | null): boolean {
  return !!err && (err.code === "PGRST202" || err.code === "42883");
}
