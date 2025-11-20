export interface CacheOptions {
  cleanupIntervalMs?: number; // default: 1000ms
  maxSize?: number; // optional max entries
}

export class SimpleCache<T = unknown> {
  private store = new Map<string, { value: T; expiry: number }>();
  private cleanupTimer: NodeJS.Timeout;
  private maxSize?: number;
  private pendingLoads = new Map<string, Promise<T>>();

  constructor(options: CacheOptions = {}) {
    const interval = options.cleanupIntervalMs ?? 1000;
    this.maxSize = options.maxSize;
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), interval);
  }

  set(key: string, value: T, ttlMs: number): void {
    if (ttlMs <= 0) throw new Error("TTL must be positive");

    if (this.maxSize && this.store.size >= this.maxSize) {
      const firstKey = this.store.keys().next().value;
      if (firstKey !== undefined) {
        this.store.delete(firstKey);
      }
    }

    this.store.set(key, {
      value,
      expiry: Date.now() + ttlMs,
    });
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiry) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  has(key: string): boolean {
    const entry = this.store.get(key);
    if (!entry) return false;
    if (Date.now() > entry.expiry) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    return this.store.size;
  }

  dispose(): void {
    clearInterval(this.cleanupTimer);
  }

  // -------------------------
  // Async getOrLoad
  // -------------------------
  async getOrLoad(
    key: string,
    loader: () => Promise<T>,
    ttlMs: number
  ): Promise<T> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;

    // Deduplicate in-flight promises
    let pending = this.pendingLoads.get(key);
    if (pending) return pending;

    const promise = loader()
      .then((value) => {
        this.set(key, value, ttlMs);
        this.pendingLoads.delete(key);
        return value;
      })
      .catch((err) => {
        this.pendingLoads.delete(key);
        throw err;
      });

    this.pendingLoads.set(key, promise);
    return promise;
  }

  private cleanupExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (now > entry.expiry) this.store.delete(key);
    }
  }
}
