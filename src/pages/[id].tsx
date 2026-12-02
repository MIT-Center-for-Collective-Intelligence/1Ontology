import React, { useCallback, useEffect, useState } from "react";
import { Box, ThemeProvider, useTheme } from "@mui/material";
import Head from "next/head";
import withAuthUser from "@components/components/hoc/withAuthUser";
import Ontology from "./Ontology";
import { NavigateLandingSection } from "./landing/navigate";
import { useRouter } from "next/router";
import { ONTOLOGY_APPS } from "@components/lib/CONSTANTS";
import { createLandingTheme } from "@components/theme/landingTheme";
import {
  REVIEW_SUFFIX,
  ReviewModeContext,
} from "@components/components/Review/ReviewModeContext";
import { useAuth } from "@components/components/context/AuthContext";
import {
  canOpenOntology,
  canReviewProposals,
} from "@components/lib/review/access";

type Mode = "platform" | "navigate" | "review";

// Hash: `#<nodeId>` → platform, `#<nodeId>/navigate` → navigator,
// `#<nodeId>/review` → the platform with the proposal review in the
// content area.
const parseHash = (raw: string): { nodeId: string; mode: Mode } => {
  const h = raw.replace(/^#/, "");
  if (!h) return { nodeId: "", mode: "platform" };
  if (h.endsWith("/navigate")) {
    return { nodeId: h.slice(0, -"/navigate".length), mode: "navigate" };
  }
  if (h.endsWith(REVIEW_SUFFIX)) {
    return { nodeId: h.slice(0, -REVIEW_SUFFIX.length), mode: "review" };
  }
  return { nodeId: h, mode: "platform" };
};

const SkillsFuture = () => {
  const router = useRouter();
  const theme = useTheme();
  // A review address opens the review for a proposal reviewer only; anyone
  // else gets the node's page.
  const [{ user, isAuthInitialized }] = useAuth();
  const canReview = canReviewProposals(user?.uname);

  const [appName, setAppName] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("platform");
  const [navInitialNodeId, setNavInitialNodeId] = useState<string | null>(null);
  const [hasVisitedNavigator, setHasVisitedNavigator] = useState(false);
  const [platformTitle, setPlatformTitle] = useState<string | null>(null);
  const [navigatorTitle, setNavigatorTitle] = useState<string | null>(null);
  const [navRequest, setNavRequest] = useState({
    view: "compass" as "compass" | "sunburst",
    n: 0,
  });

  useEffect(() => {
    if (!router.isReady) return;
    const id = ((router.query?.id || "") as string).replaceAll("_", " ");
    const findId = ONTOLOGY_APPS.find((c) => c.id === id);
    if (!findId) {
      const DEFAULT_APP_ID = ONTOLOGY_APPS[0].id.replaceAll(" ", "_");
      router.replace(`/SkillsFuture/${DEFAULT_APP_ID}`);
    } else {
      setAppName(id);
    }
  }, [router.isReady, router.query]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      const { nodeId, mode: newMode } = parseHash(window.location.hash);
      setMode(newMode);
      if (newMode === "navigate") {
        setHasVisitedNavigator(true);
        setNavInitialNodeId(nodeId || null);
      }
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const openInNavigator = useCallback(
    (nodeId: string, view?: "compass" | "sunburst") => {
      setNavRequest((current) => ({
        view: view === "sunburst" ? "sunburst" : "compass",
        n: current.n + 1,
      }));
      if (typeof window === "undefined") return;
      const target = `#${nodeId}/navigate`;
      if (window.location.hash !== target) {
        window.history.pushState(
          null,
          "",
          `${window.location.pathname}${target}`,
        );
        // pushState doesn't fire hashchange natively.
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
    },
    [],
  );

  const backToPlatform = useCallback(() => {
    if (typeof window === "undefined") return;
    const { nodeId } = parseHash(window.location.hash);
    const target = nodeId ? `#${nodeId}` : "";
    window.history.pushState(null, "", `${window.location.pathname}${target}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }, []);

  // An ontology only some accounts may open: anyone else is sent to the
  // default one, once it is known who is signed in.
  const allowed = canOpenOntology(appName, user?.uname);
  useEffect(() => {
    if (!appName || !isAuthInitialized || allowed) return;
    router.replace(`/${ONTOLOGY_APPS[0].id.replaceAll(" ", "_")}`);
  }, [appName, isAuthInitialized, allowed]);

  // Nothing of it is drawn until then.
  if (!appName || !allowed) return null;

  const tabTitle =
    (mode === "navigate"
      ? (navigatorTitle ?? platformTitle)
      : (platformTitle ?? navigatorTitle)) ??
    "Ontology of Collective Intelligence";
  const reviewing = mode === "review" && canReview;
  const title =
    reviewing && platformTitle ? `Review · ${platformTitle}` : tabTitle;

  return (
    <>
      <Head>
        <title>{title}</title>
      </Head>
      <Box sx={{ display: mode === "navigate" ? "none" : "block" }}>
        <ReviewModeContext.Provider value={reviewing}>
          <Ontology
            appName={appName}
            onOpenInNavigator={openInNavigator}
            onFocusedTitleChange={setPlatformTitle}
          />
        </ReviewModeContext.Provider>
      </Box>
      {hasVisitedNavigator && (
        <Box sx={{ display: mode === "navigate" ? "block" : "none" }}>
          <ThemeProvider
            theme={createLandingTheme(theme.palette.mode === "dark")}
          >
            <NavigateLandingSection
              isDark={theme.palette.mode === "dark"}
              appName={appName}
              initialNodeId={navInitialNodeId}
              openRequest={navRequest}
              onBackToPlatform={backToPlatform}
              onFocusedTitleChange={setNavigatorTitle}
            />
          </ThemeProvider>
        </Box>
      )}
    </>
  );
};

export default withAuthUser({
  shouldRedirectToLogin: true,
  shouldRedirectToHomeIfAuthenticated: false,
})(SkillsFuture);
