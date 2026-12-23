import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "~/screens/settings/settings";

export const Route = createFileRoute("/_app/settings")({ component: Settings });
