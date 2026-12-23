import { createFileRoute } from "@tanstack/react-router";
import { Privacy } from "~/screens/legal/privacy";

export const Route = createFileRoute("/_app/privacy")({ component: Privacy });
