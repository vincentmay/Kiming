/** A thread that makes one month of the canonical archive (see `writeMonths`). */
import { parentPort, workerData } from "node:worker_threads";
import { writeMonth } from "./month.ts";

const job = workerData as { raw: string; month: string; out: string };
parentPort!.postMessage(await writeMonth(job.raw, job.month, job.out));
