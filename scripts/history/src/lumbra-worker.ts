/** A thread that reads one byte range of Lumbra's file into canonical parts (see `writeLumbra`). */
import { parentPort, workerData } from "node:worker_threads";
import { type RangeJob, writeRange } from "./lumbra.ts";

parentPort!.postMessage(await writeRange(workerData as RangeJob));
