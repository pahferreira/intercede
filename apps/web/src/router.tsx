import {
	createRootRouteWithContext,
	createRoute,
	createRouter,
	lazyRouteComponent,
	type RouterHistory,
	redirect,
} from "@tanstack/react-router";
import type { ApiClient } from "./api";
import { rememberedCommitments } from "./commitments";
import { Layout } from "./layout";
import { Committed } from "./routes/committed";
import { FollowUp } from "./routes/follow-up";
import { Home } from "./routes/home";
import { MostNeeded } from "./routes/most-needed";
import { Pray } from "./routes/pray";
import { Privacy } from "./routes/privacy";
import { Submit } from "./routes/submit";

export type RouterContext = {
	client: ApiClient;
};

const rootRoute = createRootRouteWithContext<RouterContext>()({
	component: Layout,
});

const homeRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/",
	component: Home,
});

const submitRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/request-intention",
	component: Submit,
});

const prayRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/pray",
	validateSearch: (search): { chat?: true } =>
		search.chat === true || search.chat === "true" ? { chat: true } : {},
	component: Pray,
});

const committedRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/pray/committed",
	beforeLoad: () => {
		if (rememberedCommitments().length === 0) {
			throw redirect({ to: "/pray" });
		}
	},
	component: Committed,
});

const mostNeededRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/pray/most-needed",
	component: MostNeeded,
});

const followUpRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/intention/$code",
	component: FollowUp,
});

const privacyRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/privacy",
	component: Privacy,
});

const devRoutes = import.meta.env.DEV
	? [
			createRoute({
				getParentRoute: () => rootRoute,
				path: "/design-system",
				component: lazyRouteComponent(
					() => import("./routes/design-system"),
					"DesignSystem",
				),
			}),
		]
	: [];

const routeTree = rootRoute.addChildren([
	homeRoute,
	submitRoute,
	prayRoute,
	committedRoute,
	mostNeededRoute,
	followUpRoute,
	privacyRoute,
	...devRoutes,
]);

export function createAppRouter(
	context: RouterContext,
	history?: RouterHistory,
) {
	return createRouter({ routeTree, context, history });
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof createAppRouter>;
	}
}
