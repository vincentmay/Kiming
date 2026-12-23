import { createFileRoute } from "@tanstack/react-router";
import { Imprint } from "~/screens/legal/imprint";

export const Route = createFileRoute("/_app/imprint")({ component: Imprint });
