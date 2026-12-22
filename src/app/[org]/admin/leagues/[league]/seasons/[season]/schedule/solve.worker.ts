// The schedule generator, off the page's thread. The page stops it by terminating it, keeping the last result sent.
import { EFFORT_SECONDS, generate, improve, type Effort, type Game, type Settings, type Setup } from "@/lib/games/season-build";

export interface Job {
  kind: "generate" | "improve";
  setup: Setup;
  settings: Settings;
  /** The schedule to improve, or the locked games to keep */
  games: Game[];
  effort: Effort;
  seed: number;
}
export type Reply = { games: Game[] | null; step: number; steps: number } | { done: true; timesOnly?: boolean } | { error: string };

const send = (reply: Reply) => self.postMessage(reply);

self.onmessage = ({ data: job }: MessageEvent<Job>) => {
  const onBest = (games: Game[] | null, step: number, steps: number) => send({ games, step, steps });
  const time = { ms: EFFORT_SECONDS[job.effort] * 1000, now: Date.now };
  try {
    if (job.kind === "generate") {
      generate(job.setup, job.settings, job.games, job.effort, onBest, time);
      send({ done: true });
    } else send({ done: true, timesOnly: !improve(job.setup, job.settings, job.games, job.effort, onBest, job.seed, time) });
  } catch (e) {
    send({ error: (e as Error).message });
  }
};
