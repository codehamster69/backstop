export type PositionsErrorCode = "RPC_FAILED" | "INVALID_WALLET" | "DECODE_FAILED";

export class PositionsError extends Error {
  readonly code: PositionsErrorCode;
  constructor(code: PositionsErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "PositionsError";
    this.code = code;
  }
}
