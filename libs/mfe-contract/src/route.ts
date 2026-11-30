/** Route facts handed to a remote; DOM-free so the Worker and release tool can share it. */
export interface RemoteRoute {
  /** Full top-level path, e.g. `/achievements/cloud-migration`. */
  path: string;
  /** Remainder after the owning prefix, e.g. `cloud-migration` (empty string at the root). */
  subPath: string;
  query: URLSearchParams;
}
