import * as Sentry from "@sentry/nextjs";

import { initSentry } from "@/lib/sentry";

initSentry("client");

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
