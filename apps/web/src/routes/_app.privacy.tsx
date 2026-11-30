import { createFileRoute } from "@tanstack/react-router";
import { Privacy } from "../bearing/legal";

export const Route = createFileRoute("/_app/privacy")({ component: Privacy });
