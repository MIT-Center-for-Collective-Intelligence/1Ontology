import { createContext, useContext } from "react";

/** True while a node's review is open (`#<nodeId>/review`): the node content
 * area shows the proposal review workspace instead of the node's properties.
 * The shell stays mounted; only the hash changes. */
export const ReviewModeContext = createContext<boolean>(false);

export const useReviewMode = () => useContext(ReviewModeContext);

/** The hash that opens a node's review, as the app page reads it. */
export const REVIEW_SUFFIX = "/review";
export const reviewHash = (nodeId: string) => `#${nodeId}${REVIEW_SUFFIX}`;

/** Opens a node's review in place: pushState does not fire hashchange, so
 * it is sent by hand, as the navigator does. */
export const openReview = (nodeId: string) => {
  if (typeof window === "undefined") return;
  const target = reviewHash(nodeId);
  if (window.location.hash !== target) {
    window.history.pushState(null, "", `${window.location.pathname}${target}`);
  }
  window.dispatchEvent(new HashChangeEvent("hashchange"));
};

/** Leaves a node's review for the node itself, which is the same page in
 * platform mode. */
export const exitReview = (nodeId: string) => {
  if (typeof window === "undefined") return;
  const target = `#${nodeId}`;
  if (window.location.hash !== target) {
    window.history.pushState(null, "", `${window.location.pathname}${target}`);
  }
  window.dispatchEvent(new HashChangeEvent("hashchange"));
};

/** Opens a node itself, not its review: a skill's proposal is opened this
 * way too, as a temporary node the page builds in this UI. */
export const openNode = (nodeId: string) => {
  if (typeof window === "undefined") return;
  const target = `#${nodeId}`;
  // Always send the change, even when the hash already names the node: the
  // page listens to the event to leave the review's mode.
  window.history.pushState(null, "", `${window.location.pathname}${target}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
};

/** Sent when proposals were written, so what counts them counts again. */
export const PROPOSALS_SAVED = "review-proposals-saved";
export const proposalsSaved = () => {
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(PROPOSALS_SAVED));
};
