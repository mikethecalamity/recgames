// The schedule generator, off the page's thread. The page stops it by terminating it, keeping the last result sent.
import { generate, improve, PATIENCE, type Ended, type Game, type Settings, type Setup } from "@/lib/games/season-build";

export interface Job {
  kind: "generate" | "improve";
  setup: Setup;
  settings: Settings;
  /** The schedule to improve, or the locked games to keep */
  games: Game[];
  /** The most it may take (runSeconds) */
  seconds: number;
  seed: number;
}
export type Reply = { games: Game[] | null; step: number; steps: number } | { done: Ended } | { error: string };

const send = (reply: Reply) => self.postMessage(reply);

self.onmessage = ({ data: job }: MessageEvent<Job>) => {
  const onBest = (games: Game[] | null, step: number, steps: number) => send({ games, step, steps });
  const time = { ms: job.seconds * 1000, now: Date.now, patience: job.seconds * 1000 * PATIENCE };
  try {
    send({
      done:
        job.kind === "generate"
          ? generate(job.setup, job.settings, job.games, "high", onBest, time)
          : improve(job.setup, job.settings, job.games, "high", onBest, job.seed, time),
    });
  } catch (e) {
    send({ error: (e as Error).message });
  }
};
