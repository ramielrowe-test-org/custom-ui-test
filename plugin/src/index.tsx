import { definePage, definePlugin } from "@github-custom-ui/sdk";
import { RunLink } from "./activity.tsx";
import { DeployToProduction, DeployToStaging } from "./deploy.tsx";
import { DeploymentPage } from "./deployment.tsx";
import { Layout } from "./layout.tsx";
import { Overview, Production, Staging } from "./overview.tsx";
import { ReportPage } from "./report.tsx";
import { TestProduction, TestStaging } from "./test.tsx";

/** The pages of the shop: what is live, deployments and tests. */
export default definePlugin({
  id: "shop",
  pages: [
    definePage({ path: "/staging", title: "Staging", navigation: true, component: Staging }),
    definePage({ path: "/production", title: "Production", navigation: true, component: Production }),
    definePage({ path: "/deploy/staging", title: "Deploy to staging", component: DeployToStaging }),
    definePage({ path: "/deploy/production", title: "Deploy to production", component: DeployToProduction }),
    definePage({ path: "/test/staging", title: "Test staging", component: TestStaging }),
    definePage({ path: "/test/production", title: "Test production", component: TestProduction }),
    definePage({ path: "/deployments/$runId", title: "Deployment", component: DeploymentPage }),
    definePage({ path: "/reports/$runId", title: "Test report", component: ReportPage }),
  ],
  slots: { "run.actions": [RunLink] },
  replace: { layout: Layout, "page.home": Overview },
});
