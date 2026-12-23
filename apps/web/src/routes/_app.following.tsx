import { createFileRoute } from "@tanstack/react-router";
import { Following } from "~/screens/schedule/schedule";

export const Route = createFileRoute("/_app/following")({ component: Following });
