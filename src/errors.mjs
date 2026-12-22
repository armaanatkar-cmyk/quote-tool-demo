// Errors whose message is safe and useful to show the user; anything else is reported as a generic failure.
export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
