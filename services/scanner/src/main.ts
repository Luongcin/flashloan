/**
 * Scanner entry point placeholder.
 * Live RPC ingestion is intentionally not implemented until chain adapters,
 * validation, and provenance requirements are covered by tests.
 */
export function scannerStatus(): { ready: false; reason: string } {
  return {
    ready: false,
    reason: "Live chain adapters and validated data pipeline are not implemented yet.",
  };
}
