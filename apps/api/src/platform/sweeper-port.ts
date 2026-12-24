import type { Result } from "./result";

export type RequestSweep = () => Promise<Result<void, unknown>>;
