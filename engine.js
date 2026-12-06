// Minimal UCI client for the Stockfish WASM worker.

export class Engine {
    constructor(url) {
        this.worker = new Worker(url);
        this.queue = [];
        this.onError = null;
        this.readyPromise = new Promise((resolve) => {
            this.resolveReady = resolve;
        });
        this.worker.onmessage = (event) => this.handleLine(String(event.data).trim());
        this.worker.onerror = (event) => {
            console.error("Stockfish worker failed", event);
            for (const search of this.queue.splice(0)) search.reject(new Error("engine failed"));
            this.onError?.(event);
        };
        this.worker.postMessage("uci");
    }

    handleLine(line) {
        if (line === "uciok") {
            this.worker.postMessage("setoption name Hash value 32");
            this.worker.postMessage("isready");
            return;
        }
        if (line === "readyok") {
            this.resolveReady();
            return;
        }
        if (line.startsWith("info ")) {
            const search = this.queue[this.queue.length - 1];
            if (search) this.readInfo(search, line);
            return;
        }
        if (line.startsWith("bestmove")) {
            const search = this.queue.shift();
            if (!search) return;
            const uci = line.split(/\s+/)[1];
            search.resolve(uci && uci !== "(none)" ? { bestMove: uci, info: search.info } : null);
        }
    }

    readInfo(search, line) {
        const info = search.info || (search.info = {});
        const depth = / depth (\d+)/.exec(line);
        const cp = / score cp (-?\d+)/.exec(line);
        const mate = / score mate (-?\d+)/.exec(line);
        const pv = / pv (.+)$/.exec(line);
        if (depth) info.depth = Number(depth[1]);
        if (cp) {
            info.cp = Number(cp[1]);
            info.mate = undefined;
        }
        if (mate) {
            info.mate = Number(mate[1]);
            info.cp = undefined;
        }
        if (pv) info.pv = pv[1].trim().split(" ");
    }

    async analyze(fen, depth) {
        await this.readyPromise;
        const running = this.queue[this.queue.length - 1];
        if (running && !running.stopped) {
            // Drop the in-flight search; its bestmove still arrives and is consumed later.
            running.stopped = true;
            running.resolve(null);
            this.worker.postMessage("stop");
        }
        return new Promise((resolve, reject) => {
            this.queue.push({ resolve, reject, info: null, stopped: false });
            this.worker.postMessage(`position fen ${fen}`);
            this.worker.postMessage(`go depth ${depth}`);
        });
    }

    quit() {
        this.worker.terminate();
    }
}
