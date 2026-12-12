/** A call that failed in a way where the request may still have reached the other side. */
export class AmbiguousCallError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AmbiguousCallError";
  }
}
