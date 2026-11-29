import { createFileRoute } from "@tanstack/react-router";
import { RankingsPage } from "../bearing/rankings";

/** Every game's ranking at a glance, and the clubs across games. */
export const Route = createFileRoute("/_app/rankings")({ component: RankingsPage });
