export class ReleaseError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'duplicate-version'
      | 'not-published'
      | 'smoke-failed'
      | 'no-live-manifest'
      | 'nothing-to-roll-back'
      | 'not-verified'
      | 'invalid'
      | 'render-failed'
      | 'update-not-confirmed'
      | 'promotion-lost',
  ) {
    super(message);
    this.name = 'ReleaseError';
  }
}
