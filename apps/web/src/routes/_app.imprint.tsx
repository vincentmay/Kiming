import { createFileRoute } from "@tanstack/react-router";
import { Imprint } from "../bearing/legal";

export const Route = createFileRoute("/_app/imprint")({ component: Imprint });
