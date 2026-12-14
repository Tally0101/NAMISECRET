export class PlayBus {
    listeners = new Set();
    on(fn) {
        this.listeners.add(fn);
        return () => { this.listeners.delete(fn); };
    }
    emit(e) {
        for (const fn of [...this.listeners]) {
            try {
                fn(e);
            }
            catch (err) {
                console.warn("play bus listener failed", err);
            }
        }
    }
}
export const playBus = new PlayBus();
