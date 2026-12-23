import { createFileRoute } from "@tanstack/react-router";
import { Privacy } from "~/screens/legal/legal";

export const Route = createFileRoute("/_app/privacy")({ component: Privacy });
