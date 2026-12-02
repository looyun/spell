export class GlobalMatchers {
    constructor(options = {}) {
        this.worker = null;
        this.isInitialized = false;
        this.initPromise = null;
        this.pendingRequests = new Map();
        this.requestsByText = new Map();
        this.requestId = 0;
        this.initWaiter = null;
        this.initializationTimeout = options.initializationTimeout ?? 30000;
        this.requestTimeout = options.requestTimeout ?? 5000;
        this.maxPendingRequests = options.maxPendingRequests ?? 100;
    }

    initialize() {
        if (this.isInitialized) return Promise.resolve();
        if (this.initPromise) return this.initPromise;

        const promise = this._doInitialize();
        this.initPromise = promise;
        promise.finally(() => {
            if (this.initPromise === promise) this.initPromise = null;
        }).catch(() => {});
        return promise;
    }

    _doInitialize() {
        return new Promise((resolve, reject) => {
            let worker;
            try {
                worker = new Worker(new URL('./matchers-worker.js', import.meta.url), { type: 'module' });
                this.worker = worker;
                this.initWaiter = { resolve, reject };
            } catch (error) {
                this._teardown(error);
                reject(error);
                return;
            }

            const timeout = setTimeout(() => {
                this._failInitialization(new Error('Worker initialization timeout'));
            }, this.initializationTimeout);
            this.initWaiter.timeout = timeout;

            worker.onmessage = (e) => {
                if (worker !== this.worker) return;
                const { type, matches, id, error } = e.data || {};

                if (type === 'ready') {
                    this.isInitialized = true;
                    const waiter = this.initWaiter;
                    this.initWaiter = null;
                    if (waiter) {
                        clearTimeout(waiter.timeout);
                        waiter.resolve();
                    }
                    console.log('Tag matchers initialized successfully');
                } else if (type === 'result') {
                    const request = this.pendingRequests.get(id);
                    if (request) this._settleRequest(request, null, matches);
                } else if (type === 'error') {
                    const request = id != null ? this.pendingRequests.get(id) : null;
                    const reason = new Error(error || 'Matcher worker error');
                    if (request) {
                        this._settleRequest(request, reason);
                    } else if (id == null) {
                        this._failInitialization(reason);
                    }
                }
            };

            worker.onerror = (event) => {
                this._failInitialization(new Error(event?.message || 'Worker error'));
            };

            try {
                worker.postMessage({
                    type: 'init',
                    baseUrl: import.meta.env?.BASE_URL ?? '/'
                });
            } catch (error) {
                this._failInitialization(error);
            }
        });
    }

    _failInitialization(error) {
        console.error('Failed to initialize tag matchers:', error);
        this._teardown(error);
    }

    _teardown(error = new Error('Matcher worker stopped')) {
        const waiter = this.initWaiter;
        this.initWaiter = null;
        if (waiter) {
            clearTimeout(waiter.timeout);
            waiter.reject(error);
        }
        const worker = this.worker;
        this.worker = null;
        this.isInitialized = false;
        if (worker) worker.terminate();

        for (const request of this.pendingRequests.values()) {
            this._settleRequest(request, error);
        }
    }

    _ensureInitialized() {
        return this.isInitialized ? Promise.resolve() : this.initialize();
    }

    _settleRequest(request, error, matches) {
        if (request.settled) return;
        request.settled = true;
        clearTimeout(request.timeout);
        this.pendingRequests.delete(request.id);
        if (this.requestsByText.get(request.text) === request) {
            this.requestsByText.delete(request.text);
        }
        const hadWaiters = request.waiters.length > 0;
        for (const waiter of request.waiters) {
            waiter.signal?.removeEventListener('abort', waiter.onAbort);
            if (error) waiter.reject(error);
            else waiter.resolve(matches);
        }
        request.waiters.length = 0;
        return hadWaiters;
    }

    _sendMatchRequest(text, options = {}) {
        const signal = options.signal;
        if (signal?.aborted) {
            return Promise.reject(signal.reason || new Error('Match request cancelled'));
        }
        if (typeof text !== 'string' || !text) return Promise.resolve({ artist: [], character: [] });

        return this._ensureInitialized().then(() => {
            if (signal?.aborted) {
                throw signal.reason || new Error('Match request cancelled');
            }
            const existing = this.requestsByText.get(text);
            if (existing) return new Promise((resolve, reject) => {
                this._addWaiter(existing, signal, resolve, reject);
            });

            if (this.pendingRequests.size >= this.maxPendingRequests) {
                throw new Error('Matcher request queue is full');
            }

            const id = ++this.requestId;
            const request = {
                id,
                text,
                waiters: [],
                settled: false,
                timeout: null
            };
            this.pendingRequests.set(id, request);
            this.requestsByText.set(text, request);
            request.timeout = setTimeout(() => {
                const reason = new Error('Match request timeout');
                // 取消全部等待者后通知 Worker 丢弃这次过期扫描。
                const cancelled = this._settleRequest(request, reason);
                if (cancelled) this.worker?.postMessage({ type: 'cancel', id });
            }, this.requestTimeout);

            return new Promise((resolve, reject) => {
                this._addWaiter(request, signal, resolve, reject);
                try {
                    this.worker.postMessage({ type: 'match', text, id });
                } catch (error) {
                    this._settleRequest(request, error);
                }
            });
        });
    }

    _addWaiter(request, signal, resolve, reject) {
        if (signal?.aborted) {
            reject(signal.reason || new Error('Match request cancelled'));
            return;
        }
        const waiter = { resolve, reject, signal, onAbort: null };
        waiter.onAbort = () => {
            if (request.settled) return;
            const reason = signal.reason || new Error('Match request cancelled');
            // 仅当没有其他等待者时取消共享扫描。
            if (request.waiters.length === 1) {
                if (this._settleRequest(request, reason)) {
                    this.worker?.postMessage({ type: 'cancel', id: request.id });
                }
                return;
            }
            const index = request.waiters.indexOf(waiter);
            if (index !== -1) request.waiters.splice(index, 1);
            signal.removeEventListener('abort', waiter.onAbort);
            reject(reason);
        };
        request.waiters.push(waiter);
        signal?.addEventListener('abort', waiter.onAbort, { once: true });
    }

    async findArtistMatches(text, options) {
        try {
            const result = await this._sendMatchRequest(text, options);
            return result.artist || [];
        } catch (error) {
            console.error('Artist match failed:', error);
            return [];
        }
    }

    async findCharacterMatches(text, options) {
        try {
            const result = await this._sendMatchRequest(text, options);
            return result.character || [];
        } catch (error) {
            console.error('Character match failed:', error);
            return [];
        }
    }

    async findMatches(text, options) {
        try {
            const result = await this._sendMatchRequest(text, options);
            return {
                artist: result.artist || [],
                character: result.character || []
            };
        } catch (error) {
            console.error('Match failed:', error);
            if (options?.throwOnError) throw error;
            return { artist: [], character: [] };
        }
    }

}

export const globalMatchers = new GlobalMatchers();
