export {};
declare global {
  interface Window {
    __backstopMock?: { failNext(m?: string): void; setVaultState(s: "open" | "live"): void; reset(): void };
  }
}
