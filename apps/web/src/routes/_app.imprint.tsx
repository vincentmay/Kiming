import { createFileRoute } from "@tanstack/react-router";
import { Imprint } from "~/screens/legal/legal";

export const Route = createFileRoute("/_app/imprint")({ component: Imprint });
