/** A thread that works out one game's history of one kind (see `buildRatings`). */
import { parentPort, workerData } from "node:worker_threads";
import { type Job, runJob } from "./ratings.ts";

parentPort!.postMessage(runJob(workerData as Job));
