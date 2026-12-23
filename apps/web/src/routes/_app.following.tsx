import { createFileRoute } from "@tanstack/react-router";
import { Following } from "~/screens/following/following";

export const Route = createFileRoute("/_app/following")({ component: Following });
